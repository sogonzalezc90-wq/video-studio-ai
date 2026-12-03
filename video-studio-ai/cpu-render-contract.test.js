const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const root = __dirname;
const read = file => fs.readFileSync(path.join(root, file), "utf8");

test("all 2D production entry points submit to the remote CPU worker only", () => {
  const ui = read("public/production-ui.js");
  assert.equal((ui.match(/VSACpuRenderer\.renderFilm\(/g) || []).length, 2);
  assert.equal((ui.match(/VSAFilmRenderer\.renderFilm\(/g) || []).length, 0);
});

test("the remote CPU client is loaded before the production UI", () => {
  const html = read("public/index.html");
  assert.ok(html.indexOf("cpu-render-client.js") >= 0);
  assert.ok(html.indexOf("cpu-render-client.js") < html.indexOf("production-ui.js"));
});

test("the Cloudflare proxy requires a user session and private worker secret", () => {
  const proxy = read("functions/api/cpu-render.js");
  assert.match(proxy, /auth\/v1\/user/);
  assert.match(proxy, /CPU_RENDER_TOKEN/);
  assert.match(proxy, /startsWith\("https:\/\/"\)/);
  assert.match(proxy, /accessToken:auth\.token/);
});

test("remote CPU availability and project asset migration are checked before image quota use",()=>{
  const client=read("public/cpu-render-client.js");
  const ui=read("public/production-ui.js");
  assert.match(client,/select\("storage_bucket"\)/);
  assert.match(client,/202612020001_register_cpu_video_assets\.sql/);
  assert.match(client,/const workerReady=await checkAvailability\(status\)/);
  const mainProduction=ui.slice(ui.indexOf("window.VSAProduce2DFilm"));
  assert.ok(mainProduction.indexOf("checkAvailability(outputStatus)")<mainProduction.indexOf("VSASemanticInterpreter.analyze(story)"));
  assert.match(ui,/VSANaturalAudio\.verifyAssets\(requestedCues\)/);
});

test("the VM worker disables GPU, validates master frames, and uploads to private video storage", () => {
  const worker = read("cpu-render-worker/server.mjs");
  assert.match(worker, /--disable-gpu/);
  assert.match(worker, /--use-gl=swiftshader/);
  assert.match(worker, /maxDurationSeconds: 1200/);
  assert.match(worker, /testedDurationSeconds: 15/);
  assert.match(worker, /testedRealAudio: true/);
  assert.match(worker, /testedSpeechifyDialogue: false/);
  assert.match(worker, /testedRigMotion: false/);
  const proxy = read("functions/api/cpu-render.js");
  assert.match(proxy, /testedDurationSeconds:capabilities\.testedDurationSeconds/);
  const client = read("public/cpu-render-client.js");
  assert.match(client, /voces Speechify no validadas/);
  assert.match(client, /movimiento de rigs no validado/);
  assert.match(worker, /image\?\.id/);
  assert.match(worker, /image\.storagePath/);
  assert.match(worker, /storage\/v1\/object\/video-renders/);
  assert.match(worker, /storage_bucket:"video-renders"/);
  assert.match(worker, /rest\/v1\/project_assets/);
  assert.match(worker, /assetId/);
  assert.match(worker, /gpu: false/);
  assert.match(worker, /x-vsa-user-id/);
  assert.match(worker, /job_not_owned/);
});

test("production stays blocked until Speechify dialogue and real rig motion are proven on CPU",()=>{
  const proxy=read("functions/api/cpu-render.js");
  assert.match(proxy,/capabilities\.testedRealAudio!==true/);
  assert.match(proxy,/capabilities\.testedSpeechifyDialogue!==true/);
  assert.match(proxy,/capabilities\.testedRigMotion!==true/);
  assert.match(proxy,/Producción bloqueada\. Validaciones pendientes:/);
  assert.match(proxy,/diálogo Speechify sincronizado/);
  assert.match(proxy,/movimiento comprobado de personajes\/objetos/);
});

test("CPU worker accepts more than three waiting jobs without an artificial queue cap",()=>{
  const worker=read("cpu-render-worker/server.mjs");
  assert.doesNotMatch(worker,/MAX_QUEUE/);
  assert.doesNotMatch(worker,/cpu_queue_full/);
  assert.match(worker,/queue\.push\(job\)/);
  assert.match(worker,/while \(queue\.length\)/);
});

test("9apes jobs are durable in Supabase and renderer runs once without an HTTP listener",()=>{
  const runner=read("cpu-render-worker/run-job.mjs");
  const worker=read("cpu-render-worker/server.mjs");
  const migration=read("migrations/202612030001_secure_cpu_job_sessions.sql");
  assert.match(runner,/get_vsa_cpu_job_session/);
  assert.match(runner,/video_jobs/);
  assert.match(runner,/status:"completed"/);
  assert.match(worker,/export async function renderOnCpu/);
  assert.match(worker,/VSA_ON_DEMAND_JOB !== "1"/);
  assert.match(migration,/private\\.vsa_cpu_job_sessions/);
  assert.match(migration,/get_vsa_cpu_job_session/);
  assert.match(migration,/clear_vsa_cpu_job_session/);
});
