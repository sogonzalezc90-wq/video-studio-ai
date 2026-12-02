import { chromium } from "playwright";
import { createServer } from "node:http";
import { createReadStream, mkdirSync, statSync, writeFileSync } from "node:fs";
import { dirname, extname, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";

const here = dirname(fileURLToPath(import.meta.url));
const publicDir = resolve(here, "../public");
const outputDir = resolve(process.env.GITHUB_WORKSPACE || here, "artifacts");
const outputFile = resolve(outputDir, "vsa-9apes-cpu-smoke.mp4");
const mime = {
  ".js": "text/javascript; charset=utf-8",
  ".ogg": "audio/ogg",
  ".wav": "audio/wav",
  ".wasm": "application/wasm",
  ".task": "application/octet-stream"
};

const html = `<!doctype html><html><head><meta charset="utf-8"><title>VSA CPU render smoke</title></head>
<body><p id="video-message">Preparando prueba CPU…</p><video id="video-preview"></video><div id="video-preview-wrap"></div>
<script src="/scene-engine.js"></script>
<script src="/production-engine.js"></script>
<script src="/action-motion-engine.js"></script>
<script src="/pose-rig-engine.js"></script>
<script src="/natural-audio.js"></script>
<script src="/motion-engine.js"></script>
<script src="/film-renderer.js"></script>
</body></html>`;

const server = createServer((req, res) => {
  const pathname = new URL(req.url || "/", "http://127.0.0.1").pathname;
  if (pathname === "/__cpu_render_smoke") {
    res.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" });
    res.end(html);
    return;
  }
  const file = resolve(publicDir, "." + decodeURIComponent(pathname));
  if (file !== publicDir && !file.startsWith(publicDir + sep)) {
    res.writeHead(403); res.end(); return;
  }
  createReadStream(file)
    .on("error", () => { res.writeHead(404); res.end("Not found"); })
    .pipe(res.writeHead(200, { "content-type": mime[extname(file)] || "application/octet-stream" }));
});

const requiredAudioFiles = [
  "rain.ogg", "forest.ogg", "birds.ogg", "footsteps.ogg", "cafe.ogg", "city.ogg",
  "engine.ogg", "engine_start.ogg", "workshop.ogg", "door.ogg", "water.ogg", "factory.ogg", "plant_engine.ogg",
  "pots.ogg", "cutlery.ogg", "car_horn.wav", "coffee.ogg", "boiling.ogg", "frying.ogg",
  "chopping.ogg", "siren.ogg", "alarm.ogg", "medical.ogg"
];
for (const filename of requiredAudioFiles) {
  const audioPath = resolve(publicDir, "audio", filename);
  const size = statSync(audioPath, { throwIfNoEntry: false })?.size || 0;
  if (size < 2048) throw new Error("Falta o está incompleto el recurso de audio " + filename + " (" + size + " bytes).");
  const audioProbe = spawnSync("ffprobe", ["-v", "error", "-select_streams", "a:0", "-show_entries", "stream=codec_type", "-of", "csv=p=0", audioPath], { encoding: "utf8" });
  if (audioProbe.status !== 0 || !audioProbe.stdout.trim().includes("audio"))
    throw new Error("El recurso de audio " + filename + " no contiene una pista decodificable.");
}

let browser;
try {
  await new Promise((resolveListen, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolveListen);
  });
  const address = server.address();
  browser = await chromium.launch({
    headless: true,
    args: [
      "--no-sandbox", "--disable-setuid-sandbox", "--disable-gpu",
      "--disable-dev-shm-usage", "--use-gl=swiftshader",
      "--disable-background-timer-throttling", "--disable-renderer-backgrounding"
    ]
  });
  const page = await browser.newPage();
  page.setDefaultTimeout(120000);
  page.on("console", message => {
    if (message.type() === "error") process.stderr.write("[browser] " + message.text().slice(0, 500) + "\n");
  });
  page.on("pageerror", error => process.stderr.write("[browser] " + String(error.message || error).slice(0, 500) + "\n"));
  await page.goto("http://127.0.0.1:" + address.port + "/__cpu_render_smoke", { waitUntil: "domcontentloaded" });

  const result = await page.evaluate(async () => {
    const capabilities = {
      secureContext: window.isSecureContext,
      offlineAudio: typeof OfflineAudioContext === "function",
      videoEncoder: typeof VideoEncoder === "function",
      rendererLoaded: typeof window.VSAFilmRenderer?.renderFilm === "function",
      naturalAudioLoaded: typeof window.VSANaturalAudio?.load === "function"
    };
    if (!capabilities.secureContext || !capabilities.offlineAudio || !capabilities.videoEncoder ||
        !capabilities.rendererLoaded || !capabilities.naturalAudioLoaded) {
      throw new Error("El Chromium CPU no cumple el preflight: " + JSON.stringify(capabilities));
    }

    const master = document.createElement("canvas");
    master.width = 1280; master.height = 720;
    const draw = master.getContext("2d");
    const sky = draw.createLinearGradient(0, 0, 0, 720);
    sky.addColorStop(0, "#172b4d"); sky.addColorStop(1, "#d18b45");
    draw.fillStyle = sky; draw.fillRect(0, 0, 1280, 720);
    draw.fillStyle = "#263747"; draw.fillRect(0, 500, 1280, 220);
    draw.fillStyle = "#b51f2e"; draw.fillRect(330, 390, 620, 150);
    draw.beginPath(); draw.moveTo(460, 390); draw.lineTo(560, 300); draw.lineTo(790, 300); draw.lineTo(880, 390); draw.closePath();
    draw.fillStyle = "#b51f2e"; draw.fill();
    draw.fillStyle = "#b8d5e8"; draw.fillRect(575, 315, 190, 70);
    draw.fillStyle = "#111827";
    draw.beginPath(); draw.arc(470, 540, 58, 0, Math.PI * 2); draw.fill();
    draw.beginPath(); draw.arc(820, 540, 58, 0, Math.PI * 2); draw.fill();
    draw.fillStyle = "#d9d9d9";
    draw.beginPath(); draw.arc(470, 540, 25, 0, Math.PI * 2); draw.fill();
    draw.beginPath(); draw.arc(820, 540, 25, 0, Math.PI * 2); draw.fill();

    const imageUrl = master.toDataURL("image/png");
    const manifest = {
      schemaVersion: 3,
      id: "9apes-cpu-smoke",
      projectId: "cpu-smoke-fixture",
      title: "VIDEO STUDIO AI · Prueba CPU 9apes",
      targetSeconds: 15,
      maxSegmentSeconds: 15,
      segments: [{
        id: "seg-0001", order: 1, startSeconds: 0, endSeconds: 15,
        durationSeconds: 15, visualPrompt: "Prueba técnica de composición 2D con imagen maestra fija.",
        characters: [], actions: [], dialogues: [],
        assets: { image: { id: "fixture-master-001", storagePath: "fixture/master.png", type: "image", url: imageUrl } },
        references: { characters: [], environment: null, props: [] },
        audioSources: [{ offsetSeconds: 0, durationSeconds: 15, text: "Taller mecánico al atardecer (música de suspenso, ambiente de taller, motor de automóvil).", cues: ["workshop", "engine"] }],
        audioCues: ["workshop", "engine"]
      }]
    };
    const validation = window.VSAProductionEngine.validateManifest(manifest, { requireImage: true });
    if (!validation.valid) throw new Error("Manifiesto de prueba inválido: " + validation.errors.join(" "));
    const started = performance.now();
    const blob = await window.VSAFilmRenderer.renderFilm(manifest, document.getElementById("video-message"), { allowStaticFixture: true });
    const elapsedMs = Math.round(performance.now() - started);
    if (!(blob instanceof Blob) || blob.type !== "video/mp4" || blob.size < 100000) {
      throw new Error("El motor no devolvió un MP4 válido: " + JSON.stringify({ type: blob?.type, size: blob?.size }));
    }
    const bytes = new Uint8Array(await blob.arrayBuffer());
    let binary = "";
    for (let i = 0; i < bytes.length; i += 0x8000) {
      binary += String.fromCharCode(...bytes.subarray(i, Math.min(i + 0x8000, bytes.length)));
    }
    return {
      capabilities, elapsedMs, size: blob.size,
      base64: btoa(binary),
      status: document.getElementById("video-message")?.textContent || "",
    motionValidation: "codec/audio fixture only; no character rig motion or Speechify dialogue"
    };
  });

  mkdirSync(outputDir, { recursive: true });
  const mp4 = Buffer.from(result.base64, "base64");
  if (mp4.subarray(4, 8).toString("ascii") !== "ftyp") throw new Error("La firma del archivo no corresponde a un contenedor MP4.");
  writeFileSync(outputFile, mp4);

  const probe = spawnSync("ffprobe", [
    "-v", "error", "-show_entries", "stream=codec_type,codec_name",
    "-show_entries", "format=duration", "-of", "json", outputFile
  ], { encoding: "utf8" });
  if (probe.status !== 0) throw new Error("ffprobe no pudo validar el MP4: " + (probe.stderr || probe.error || "error desconocido"));
  const metadata = JSON.parse(probe.stdout);
  const streams = metadata.streams || [];
  const video = streams.find(stream => stream.codec_type === "video");
  const audio = streams.find(stream => stream.codec_type === "audio");
  const duration = Number(metadata.format?.duration);
  if (!video || !audio) throw new Error("El MP4 debe contener video y audio. Streams: " + JSON.stringify(streams));
  if (video.codec_name !== "h264") throw new Error("Códec de video inesperado: " + video.codec_name);
  if (audio.codec_name !== "aac") throw new Error("Códec de audio inesperado: " + audio.codec_name);
  if (!Number.isFinite(duration) || Math.abs(duration - 15) > 0.5) throw new Error("Duración MP4 inesperada: " + duration);

  const audioProbe = spawnSync("ffmpeg", [
    "-hide_banner", "-i", outputFile, "-map", "0:a:0", "-af", "volumedetect", "-f", "null", "-"
  ], { encoding: "utf8" });
  if (audioProbe.status !== 0) throw new Error("No se pudo medir el nivel de audio del MP4: " + (audioProbe.stderr || audioProbe.error || "error desconocido"));
  const meanVolumeMatch = (audioProbe.stderr || "").match(/mean_volume:\s*(-?Infinity|-?[0-9.]+)\s*dB/i);
  const meanVolume = meanVolumeMatch ? Number(meanVolumeMatch[1]) : Number.NEGATIVE_INFINITY;
  if (!Number.isFinite(meanVolume) || meanVolume < -55)
    throw new Error("La pista AAC está ausente o prácticamente en silencio. Nivel medio: " + meanVolume + " dB");

  const elapsedMinutes = result.elapsedMs / 60000;
  process.stdout.write(JSON.stringify({
    result: "PASS",
    runner: "9apes-2vcpu-ubuntu-2404",
    cpuOnly: true,
    testDurationSeconds: 15,
    elapsedRenderSeconds: Math.round(result.elapsedMs / 1000),
    estimatedVcpuMinutes: Number((elapsedMinutes * 2).toFixed(2)),
    mp4Bytes: mp4.length,
    videoCodec: video.codec_name,
    audioCodec: audio.codec_name,
    audioMeanVolumeDb: Number(meanVolume.toFixed(1)),
    motionValidation: "codec/audio fixture only; no character rig motion or Speechify dialogue",
    durationSeconds: duration,
    artifact: outputFile,
    rendererStatus: result.status
  }, null, 2) + "\n");
} catch (error) {
  process.stderr.write("CPU render smoke failed: " + String(error?.stack || error) + "\n");
  process.exitCode = 1;
} finally {
  if (browser) await browser.close().catch(() => {});
  await new Promise(resolveClose => server.close(resolveClose));
}
