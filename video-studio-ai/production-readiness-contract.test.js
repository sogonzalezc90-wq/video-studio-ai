const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const read=file=>fs.readFileSync(file,"utf8");

const html=read("public/index.html");
const ui=read("public/production-ui.js");
const client=read("public/cpu-render-client.js");
const proxy=read("functions/api/cpu-render.js");
const worker=read("cpu-render-worker/server.mjs");
const jobs=read("functions/api/jobs.js");

test("production UI distinguishes worker software from a provisioned persistent host",()=>{
  assert.match(html,/ese código no crea ni enciende una máquina Linux persistente/i);
  assert.match(html,/no es el servidor HTTP de producción/i);
  assert.match(html,/CPU_RENDER_URL/);
  assert.match(html,/CPU_RENDER_TOKEN/);
});

test("9apes Actions runner is not represented as the permanent render service",()=>{
  assert.match(html,/workflow que solicita un runner 9apes temporal/i);
  assert.match(html,/no demuestra que el runner esté registrado o conectado/i);
});

test("master-frame generation remains available independently of remote rendering",()=>{
  const start=ui.indexOf('generateImagesButton.addEventListener("click"');
  const end=ui.indexOf('const exportRow=',start);
  assert.ok(start>=0&&end>start);
  const handler=ui.slice(start,end);
  assert.match(handler,/generateSegmentImages\(manifest,generateImagesButton,generationStatus\)/);
  assert.doesNotMatch(handler,/checkAvailability|renderFilm/);
});

test("film export is fail-closed before spending image quota or rendering locally",()=>{
  const start=ui.indexOf("window.VSAProduce2DFilm=async function");
  const end=ui.indexOf("function syncFilmDurations",start);
  const production=ui.slice(start,end);
  assert.ok(production.indexOf("checkAvailability(outputStatus)")>=0);
  assert.ok(production.indexOf("checkAvailability(outputStatus)")<production.indexOf("generateSegmentImages(manifest,generateButton,status)"));
  assert.match(client,/VSACpuRenderer/);
  assert.doesNotMatch(ui,/VSAFilmRenderer\.renderFilm\(/);
});

test("remote client never falls back to a local renderer or paid provider",()=>{
  assert.match(client,/\/api\/cpu-render/);
  assert.match(client,/No se iniciará el render ni se utilizará el procesador local/);
  assert.doesNotMatch(client,/VSAFilmRenderer|fallbackToLocal|paidProvider/i);
});

test("worker capabilities cannot claim Speechify dialogue or rig motion as validated",()=>{
  assert.match(worker,/testedSpeechifyDialogue: false/);
  assert.match(worker,/testedRigMotion: false/);
  assert.match(proxy,/capabilities\.testedSpeechifyDialogue!==true/);
  assert.match(proxy,/capabilities\.testedRigMotion!==true/);
  assert.match(proxy,/Producción bloqueada\. Validaciones pendientes:/);
  assert.match(proxy,/diálogo Speechify sincronizado/);
  assert.match(proxy,/movimiento comprobado de personajes\/objetos/);
});

test("worker requires original master-image identity and storage path",()=>{
  assert.match(worker,/image\?\.id/);
  assert.match(worker,/image\?\.storagePath/);
  assert.match(worker,/Cada segmento debe conservar su imagen maestra fija, ID y ruta original/);
});

test("only a healthy CPU-only worker with authenticated capability checks is accepted",()=>{
  assert.match(proxy,/health\.mode!==\"cpu-only\"/);
  assert.match(proxy,/health\.gpu!==false/);
  assert.match(proxy,/\/v1\/capabilities/);
  assert.match(proxy,/startsWith\(\"https:\/\/\"\)/);
});

test("semantic analysis is not blocked by the unrelated eight-per-day database counter",()=>{
  const start=jobs.indexOf('if(body.action==="interpret_story")');
  const end=jobs.indexOf('if(body.action==="list_speechify_voices")',start);
  const semantic=jobs.slice(start,end);
  assert.ok(start>=0&&end>start);
  assert.doesNotMatch(semantic,/reserveFreeAiQuota\(semanticAuth,"interpret"\)/);
  assert.doesNotMatch(semantic,/semantic_daily_quota_exhausted/);
  assert.match(semantic,/workers_ai_free_quota_exhausted/);
  assert.match(semantic,/provider-free-allocation-only-no-paid-fallback/);
});

test("weekly five-film target is distinguished from daily image and analysis quotas",()=>{
  assert.match(html,/La meta acordada es producir 5 videos por semana de hasta 20 minutos cada uno/);
  assert.match(html,/no impone un límite diario, semanal ni total a la cantidad de videos solicitados/);
  assert.match(html,/sin proveedor alternativo ni cargos automáticos/);
  assert.doesNotMatch(html,/30 imágenes diarias/);
  assert.doesNotMatch(jobs,/reserveFreeAiQuota\(imageAuth,"image"\)/);
  assert.doesNotMatch(jobs,/límite interno gratuito de 30 imágenes/);
});

test("video submission has no artificial three-job or daily/weekly count cap",()=>{
  assert.doesNotMatch(worker,/MAX_QUEUE/);
  assert.doesNotMatch(worker,/cpu_queue_full/);
  assert.match(worker,/while \(queue\.length\)/);
  assert.match(worker,/maxDurationSeconds: 1200, maxSegments: 80/);
});
