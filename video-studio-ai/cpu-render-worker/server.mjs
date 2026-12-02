import http from "node:http";
import os from "node:os";
import { randomUUID } from "node:crypto";
import { chromium } from "playwright";

const PORT = Number(process.env.PORT || 8788);
const APP_ORIGIN = String(process.env.APP_ORIGIN || "").replace(/\/$/, "");
const SUPABASE_URL = String(process.env.SUPABASE_URL || "").replace(/\/$/, "");
const SUPABASE_ANON_KEY = String(process.env.SUPABASE_ANON_KEY || "");
const WORKER_TOKEN = String(process.env.CPU_WORKER_TOKEN || "");
const MAX_BODY = 4 * 1024 * 1024;
const MAX_QUEUE = 3;
const MAX_RETAINED_JOBS = 100;
const JOB_RETENTION_MS = 24 * 60 * 60 * 1000;
const jobs = new Map();
const queue = [];
let active = false;

function pruneJobs() {
  const cutoff = Date.now() - JOB_RETENTION_MS;
  const terminal = [];
  for (const [id, job] of jobs) {
    if (job.status !== "completed" && job.status !== "failed") continue;
    if (job.updatedAt < cutoff) jobs.delete(id);
    else terminal.push([id, job]);
  }
  terminal.sort((a, b) => a[1].updatedAt - b[1].updatedAt);
  while (terminal.length > MAX_RETAINED_JOBS) {
    const [id] = terminal.shift();
    jobs.delete(id);
  }
}

function send(res, status, value) {
  res.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
  res.end(JSON.stringify(value));
}
function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0, chunks = [];
    req.on("data", chunk => {
      size += chunk.length;
      if (size > MAX_BODY) { reject(Object.assign(new Error("El manifiesto supera 4 MB."), { status: 413 })); req.destroy(); return; }
      chunks.push(chunk);
    });
    req.on("end", () => {
      try { resolve(JSON.parse(Buffer.concat(chunks).toString("utf8"))); }
      catch { reject(Object.assign(new Error("JSON inválido."), { status: 400 })); }
    });
    req.on("error", reject);
  });
}
function authorized(req) {
  const value = req.headers.authorization || "";
  return value.startsWith("Bearer ") && value.slice(7) === WORKER_TOKEN;
}
async function verifyUser(accessToken) {
  const response = await fetch(SUPABASE_URL + "/auth/v1/user", {
    headers: { apikey: SUPABASE_ANON_KEY, authorization: "Bearer " + accessToken }
  });
  if (!response.ok) throw Object.assign(new Error("La sesión de Supabase no es válida."), { status: 401 });
  return response.json();
}
async function verifyProject(projectId, userId, accessToken) {
  const url = SUPABASE_URL + "/rest/v1/projects?select=id&id=eq." +
    encodeURIComponent(projectId) + "&user_id=eq." + encodeURIComponent(userId);
  const response = await fetch(url, { headers: { apikey: SUPABASE_ANON_KEY, authorization: "Bearer " + accessToken } });
  const rows = await response.json().catch(() => []);
  if (!response.ok || !Array.isArray(rows) || !rows.length)
    throw Object.assign(new Error("El proyecto no pertenece a esta cuenta o no está disponible."), { status: 403 });
}
function validateManifest(manifest) {
  if (!manifest || typeof manifest !== "object" || !manifest.projectId || !Array.isArray(manifest.segments))
    throw Object.assign(new Error("Falta un manifiesto de producción válido."), { status: 400 });
  const seconds = Number(manifest.targetSeconds);
  if (!Number.isFinite(seconds) || seconds < 15 || seconds > 1200)
    throw Object.assign(new Error("La duración debe estar entre 15 segundos y 20 minutos."), { status: 400 });
  if (!manifest.segments.length || manifest.segments.length > 80)
    throw Object.assign(new Error("La producción admite entre 1 y 80 segmentos."), { status: 400 });
  for (const segment of manifest.segments) {
    const image = segment.assets?.image;
    if (!image?.id || !image?.storagePath || !image?.url || image.type === "video")
      throw Object.assign(new Error("Cada segmento debe conservar su imagen maestra fija, ID y ruta original."), { status: 400 });
  }
}
async function deleteUploadedObject(path, job) {
  const endpoint=SUPABASE_URL+"/storage/v1/object/video-renders/"+path.split("/").map(encodeURIComponent).join("/");
  await fetch(endpoint,{method:"DELETE",headers:{apikey:SUPABASE_ANON_KEY,authorization:"Bearer "+job.accessToken}}).catch(()=>{});
}
async function uploadMp4(bytes, job) {
  const path=job.user.id+"/"+job.manifest.projectId+"/cpu-render/"+job.id+".mp4";
  const endpoint=SUPABASE_URL+"/storage/v1/object/video-renders/"+path.split("/").map(encodeURIComponent).join("/");
  const owner=await verifyUser(job.accessToken);
  if(owner.id!==job.user.id)throw new Error("La sesión expiró o cambió de propietario antes de guardar el MP4.");
  const response=await fetch(endpoint,{
    method:"POST",
    headers:{
      apikey:SUPABASE_ANON_KEY,
      authorization:"Bearer "+job.accessToken,
      "content-type":"video/mp4",
      "x-upsert":"false"
    },
    body:bytes
  });
  if(!response.ok){
    const detail=await response.text().catch(()=>"");
    throw new Error("No se pudo guardar el MP4 en video-renders: HTTP "+response.status+" "+detail.slice(0,240));
  }
  let assetId=null;
  try{
    const fileName="VIDEO-STUDIO-AI-"+job.id+".mp4";
    const assetResponse=await fetch(SUPABASE_URL+"/rest/v1/project_assets?select=id",{
      method:"POST",
      headers:{
        apikey:SUPABASE_ANON_KEY,
        authorization:"Bearer "+job.accessToken,
        "content-type":"application/json",
        prefer:"return=representation"
      },
      body:JSON.stringify({
        project_id:job.manifest.projectId,
        user_id:job.user.id,
        storage_path:path,
        file_name:fileName,
        mime_type:"video/mp4",
        asset_type:"video",
        storage_bucket:"video-renders"
      })
    });
    const records=await assetResponse.json().catch(()=>[]);
    if(!assetResponse.ok||!Array.isArray(records)||!records[0]?.id)
      throw new Error("El MP4 se subió, pero no se pudo registrar en la biblioteca del proyecto: HTTP "+assetResponse.status+" "+JSON.stringify(records).slice(0,260));
    assetId=records[0].id;
    const signedResponse=await fetch(SUPABASE_URL+"/storage/v1/object/sign/video-renders/"+
      path.split("/").map(encodeURIComponent).join("/"),{
      method:"POST",
      headers:{
        apikey:SUPABASE_ANON_KEY,
        authorization:"Bearer "+job.accessToken,
        "content-type":"application/json"
      },
      body:JSON.stringify({expiresIn:86400})
    });
    const signed=await signedResponse.json().catch(()=>({}));
    if(!signedResponse.ok||!(signed.signedURL||signed.signedUrl))
      throw new Error("No se pudo crear el enlace temporal de descarga del MP4.");
    return {
      storagePath:path,assetId,signedUrl:new URL(signed.signedURL||signed.signedUrl,SUPABASE_URL).href
    };
  }catch(error){
    if(assetId){
      await fetch(SUPABASE_URL+"/rest/v1/project_assets?id=eq."+encodeURIComponent(assetId),{
        method:"DELETE",
        headers:{apikey:SUPABASE_ANON_KEY,authorization:"Bearer "+job.accessToken}
      }).catch(()=>{});
    }
    await deleteUploadedObject(path,job);
    throw error;
  }
}
async function renderOnCpu(job) {
  job.status = "starting";
  job.updatedAt = Date.now();
  let browser;
  try {
    browser = await chromium.launch({
      headless: true,
      args: [
        "--no-sandbox", "--disable-setuid-sandbox", "--disable-gpu",
        "--disable-dev-shm-usage", "--use-gl=swiftshader",
        "--disable-background-timer-throttling", "--disable-renderer-backgrounding"
      ]
    });
    const context = await browser.newContext({ acceptDownloads: false });
    const projectRef = new URL(SUPABASE_URL).hostname.split(".")[0];
    await context.addInitScript(({ url, key }) => {
      localStorage.setItem("vsa_url", url);
      localStorage.setItem("vsa_key", key);
    }, { url: SUPABASE_URL, key: SUPABASE_ANON_KEY });
    const page = await context.newPage();
    page.setDefaultTimeout(120000);
    page.on("console", message => {
      if (message.type() === "error") console.error("[render-page]", message.text().slice(0, 400));
    });
    page.on("pageerror", error => console.error("[render-page]", String(error.message || error).slice(0, 400)));
    await page.goto(APP_ORIGIN, { waitUntil: "domcontentloaded", timeout: 60000 });
    await page.waitForFunction(() =>
      typeof window.VSAFilmRenderer?.renderFilm === "function" &&
      typeof window.VSASupabaseClient === "function", null, { timeout: 60000 });
    const runtime = await page.evaluate(() => ({
      secure: window.isSecureContext,
      offlineAudio: typeof OfflineAudioContext === "function",
      videoEncoder: typeof VideoEncoder === "function"
    }));
    if (!runtime.secure || !runtime.offlineAudio || !runtime.videoEncoder)
      throw new Error("Chromium CPU no ofrece un contexto HTTPS con OfflineAudioContext y WebCodecs. No se usará GPU ni un render alternativo.");
    const restoredUserId = await page.evaluate(async session => {
      const client = window.VSASupabaseClient();
      const { error } = await client.auth.setSession({
        access_token: session.accessToken,
        refresh_token: session.refreshToken
      });
      if (error) throw new Error("No se pudo establecer la sesión de Supabase en el navegador CPU: " + error.message);
      const { data, error: userError } = await client.auth.getUser();
      if (userError || !data?.user) throw new Error("No se pudo verificar la sesión restaurada.");
      return data.user.id;
    }, { accessToken: job.accessToken, refreshToken: job.refreshToken });
    if (restoredUserId !== job.user.id) throw new Error("La sesión restaurada no corresponde al propietario del proyecto.");

    job.status = "rendering";
    job.updatedAt = Date.now();
    const prepared = await page.evaluate(async manifest => {
      const sb = window.VSASupabaseClient();
      const { data: { user }, error } = await sb.auth.getUser();
      if (error || !user) throw new Error("La sesión no se pudo restaurar en el trabajador CPU.");
      for (const segment of manifest.segments) {
        const image = segment.assets.image;
        const { data, error: signedError } = await sb.storage.from("video-assets").createSignedUrl(image.storagePath, 3600);
        if (signedError || !data?.signedUrl) throw new Error("No se pudo renovar la URL de la imagen maestra " + segment.id + ".");
        image.url = data.signedUrl;
      }
      const { data: sessionData, error: sessionError } = await sb.auth.getSession();
      if (sessionError || !sessionData?.session?.access_token) throw new Error("No se pudo renovar la sesión para guardar el MP4.");
      return { userId: user.id, segments: manifest.segments.length, accessToken: sessionData.session.access_token };
    }, job.manifest);
    if (prepared.userId !== job.user.id) throw new Error("La sesión cambió de usuario durante el renderizado.");
    job.accessToken = prepared.accessToken;

    await page.evaluate(async manifest => {
      const status = document.getElementById("video-message") || document.createElement("p");
      await window.VSAFilmRenderer.renderFilm(manifest, status);
      const video = document.getElementById("video-preview");
      if (!video?.src) throw new Error("El renderizador no expuso el MP4 terminado.");
      const response = await fetch(video.src);
      if (!response.ok) throw new Error("No se pudo recuperar el MP4 generado.");
      window.__vsaCpuRenderBlob = await response.blob();
    }, job.manifest);

    const meta = await page.evaluate(async () => {
      const sessionResult=await window.VSASupabaseClient().auth.getSession();
      if(sessionResult.error||!sessionResult.data?.session?.access_token)
        throw new Error("La sesión de Supabase expiró antes de guardar el MP4.");
      const userResult=await window.VSASupabaseClient().auth.getUser();
      if(userResult.error||!userResult.data?.user)
        throw new Error("No se pudo volver a verificar al propietario antes de guardar el MP4.");
      return {
        size:window.__vsaCpuRenderBlob?.size||0,
        type:window.__vsaCpuRenderBlob?.type||"",
        accessToken:sessionResult.data.session.access_token,
        userId:userResult.data.user.id
      };
    });
    if(meta.userId!==job.user.id)throw new Error("La sesión cambió de propietario antes de guardar el MP4.");
    job.accessToken=meta.accessToken;
    if (!meta.size || meta.type !== "video/mp4") throw new Error("El motor no produjo un MP4 válido.");
    const chunks = [];
    const chunkSize = 4 * 1024 * 1024;
    for (let offset = 0; offset < meta.size; offset += chunkSize) {
      const base64 = await page.evaluate(async ({ offset, size }) => {
        const part = await window.__vsaCpuRenderBlob.slice(offset, Math.min(offset + size, window.__vsaCpuRenderBlob.size)).arrayBuffer();
        let binary = "";
        const bytes = new Uint8Array(part);
        for (let i = 0; i < bytes.length; i += 0x8000)
          binary += String.fromCharCode(...bytes.subarray(i, Math.min(i + 0x8000, bytes.length)));
        return btoa(binary);
      }, { offset, size: chunkSize });
      chunks.push(Buffer.from(base64, "base64"));
      job.progress = Math.min(95, Math.round((offset + chunkSize) / meta.size * 90) + 5);
      job.updatedAt = Date.now();
    }
    const bytes = Buffer.concat(chunks);
    job.status = "uploading";
    job.updatedAt = Date.now();
    const output = await uploadMp4(bytes, job);
    job.result = { ...output, bytes: bytes.length, mimeType: "video/mp4" };
    job.progress = 100;
    job.status = "completed";
    job.updatedAt = Date.now();
  } catch (error) {
    job.status = "failed";
    job.error = String(error?.message || error).slice(0, 700);
    job.updatedAt = Date.now();
  } finally {
    job.accessToken = "";
    job.refreshToken = "";
    job.manifest = null;
    if (browser) await browser.close().catch(() => {});
  }
}
async function drainQueue() {
  if (active) return;
  active = true;
  try {
    while (queue.length) {
      const job = queue.shift();
      await renderOnCpu(job);
    }
  } finally {
    active = false;
    // Recover queued work if an unexpected error escapes an individual job.
    if (queue.length) void drainQueue();
  }
}
function snapshot(job) {
  return {
    id: job.id, status: job.status, progress: job.progress || 0,
    updatedAt: job.updatedAt, result: job.result || null, error: job.error || null
  };
}
const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, "http://localhost");
    if (req.method === "GET" && url.pathname === "/health")
      return send(res, 200, { ok: true, service: "vsa-cpu-render-worker", mode: "cpu-only", gpu: false, architecture: process.arch, platform: process.platform, cpuThreads: os.cpus().length, totalMemoryBytes: os.totalmem(), active, queued: queue.length });
    if (!WORKER_TOKEN || !APP_ORIGIN || !SUPABASE_URL || !SUPABASE_ANON_KEY)
      return send(res, 503, { ok: false, error: "worker_not_configured" });
    if (!authorized(req)) return send(res, 401, { ok: false, error: "unauthorized" });
    if (req.method === "GET" && url.pathname === "/v1/capabilities")
      return send(res, 200, {
        ok: true, renderer: "VSAFilmRenderer", mode: "cpu-only", gpu: false,
        maxDurationSeconds: 1200, maxSegments: 80, concurrency: 1,
        testedDurationSeconds: 15, testedSegments: 1,
        testedRealAudio: true, testedSpeechifyDialogue: false, testedRigMotion: false
      });
    if (req.method === "POST" && url.pathname === "/v1/jobs") {
      pruneJobs();
      const body = await readBody(req);
      if (queue.length >= MAX_QUEUE) return send(res, 429, { ok: false, error: "cpu_queue_full", message: "La cola CPU está llena. Intenta más tarde." });
      const accessToken = String(body.accessToken || "");
      const refreshToken = String(body.refreshToken || "");
      if (!accessToken || !refreshToken || !body.manifest) return send(res, 400, { ok: false, error: "missing_session_or_manifest" });
      validateManifest(body.manifest);
      const user = await verifyUser(accessToken);
      await verifyProject(body.manifest.projectId, user.id, accessToken);
      const job = {
        id: randomUUID(), user, accessToken, refreshToken,
        expiresAt: Number(body.expiresAt) || 0,
        manifest: body.manifest, status: "queued", progress: 0, updatedAt: Date.now()
      };
      jobs.set(job.id, job);
      queue.push(job);
      void drainQueue();
      return send(res, 202, { ok: true, job: snapshot(job) });
    }
    const match = url.pathname.match(/^\/v1\/jobs\/([0-9a-f-]{36})$/i);
    if (req.method === "GET" && match) {
      pruneJobs();
      const job = jobs.get(match[1]);
      if (!job) return send(res, 404, { ok: false, error: "job_not_found" });
      if (!req.headers["x-vsa-user-id"] || req.headers["x-vsa-user-id"] !== job.user.id)
        return send(res, 403, { ok: false, error: "job_not_owned" });
      return send(res, 200, { ok: true, job: snapshot(job) });
    }
    return send(res, 404, { ok: false, error: "not_found" });
  } catch (error) {
    return send(res, Number(error?.status) || 500, { ok: false, error: "cpu_worker_error", message: String(error?.message || error).slice(0, 700) });
  }
});
if (APP_ORIGIN && !APP_ORIGIN.startsWith("https://")) throw new Error("APP_ORIGIN must use HTTPS.");
if (SUPABASE_URL && !SUPABASE_URL.startsWith("https://")) throw new Error("SUPABASE_URL must use HTTPS.");
if (WORKER_TOKEN && WORKER_TOKEN.length < 32) throw new Error("CPU_WORKER_TOKEN must contain at least 32 characters.");
server.listen(PORT, "0.0.0.0", () => console.log("VSA CPU worker listening on " + PORT + " (CPU-only; GPU disabled)"));
