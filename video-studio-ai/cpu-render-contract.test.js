const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const root = __dirname;
const read = file => fs.readFileSync(path.join(root, file), "utf8");

test("all 2D production entry points submit to the remote CPU renderer only", () => {
  const ui = read("public/production-ui.js");
  assert.equal((ui.match(/VSACpuRenderer\\.renderFilm\\(/g) || []).length, 2);
  assert.equal((ui.match(/VSAFilmRenderer\\.renderFilm\\(/g) || []).length, 0);
});
test("the remote CPU client is loaded before the production UI", () => {
  const html = read("public/index.html");
  assert.ok(html.indexOf("cpu-render-client.js") >= 0);
  assert.ok(html.indexOf("cpu-render-client.js") < html.indexOf("production-ui.js"));
});
test("Cloudflare creates durable Supabase jobs and dispatches GitHub Actions", () => {
  const proxy = read("functions/api/cpu-render.js");
  assert.match(proxy, /auth\\/v1\\/user/);
  assert.match(proxy, /GITHUB_ACTIONS_DISPATCH_TOKEN/);
  assert.match(proxy, /dispatches/);
  assert.match(proxy, /save_vsa_cpu_job_session/);
  assert.match(proxy, /reserve_vsa_9apes_runner_minutes/);
  assert.match(proxy, /video_jobs/);
  assert.doesNotMatch(proxy, /CPU_RENDER_URL|CPU_RENDER_TOKEN/);
});
test("remote CPU availability and project asset migration are checked before image quota use",()=>{
  const client=read("public/cpu-render-client.js");
  const ui=read("public/production-ui.js");
  assert.match(client,/select\\("storage_bucket"\\)/);
  assert.match(client,/202612020001_register_cpu_video_assets\\.sql/);
  assert.match(client,/const workerReady=await checkAvailability\\(status\\)/);
  const mainProduction=ui.slice(ui.indexOf("window.VSAProduce2DFilm"));
  assert.ok(mainProduction.indexOf("checkAvailability(outputStatus)")<mainProduction.indexOf("VSASemanticInterpreter.analyze(story)"));
  assert.match(ui,/VSANaturalAudio\\.verifyAssets\\(requestedCues\\)/);
});
test("the one-shot renderer is CPU-only, keeps master images and uploads the MP4 to Supabase", () => {
  const worker = read("cpu-render-worker/server.mjs");
  assert.match(worker, /--disable-gpu/);
  assert.match(worker, /--use-gl=swiftshader/);
  assert.match(worker, /maxDurationSeconds: 1200/);
  assert.match(worker, /image\\?\\.id/);
  assert.match(worker, /image\\.storagePath/);
  assert.match(worker, /storage\\/v1\\/object\\/video-renders/);
  assert.match(worker, /storage_bucket:"video-renders"/);
  assert.match(worker, /gpu: false/);
  assert.match(worker, /export async function renderOnCpu/);
  assert.match(worker, /VSA_ON_DEMAND_JOB !== "1"/);
});
test("9apes workflow uses an on-demand self-hosted CPU runner and no persistent HTTP endpoint",()=>{
  const workflow=fs.readFileSync(path.join(root,"../.github/workflows/9apes-on-demand-cpu-render.yml"),"utf8");
  assert.match(workflow,/workflow_dispatch/);
  assert.match(workflow,/self-hosted, linux, x64, 9apes-2vcpu-ubuntu-2404/);
  assert.match(workflow,/timeout-minutes: 60/);
  const proxy=read("functions/api/cpu-render.js");
  assert.doesNotMatch(proxy,/CPU_RENDER_URL|CPU_RENDER_TOKEN/);
});
test("short-lived user session is kept in private Supabase schema and deleted after render",()=>{
  const runner=read("cpu-render-worker/run-job.mjs");
  const migration=read("supabase/migrations/202612030002_9apes_on_demand_cpu_jobs.sql");
  assert.match(runner,/get_vsa_cpu_job_session/);
  assert.match(runner,/clear_vsa_cpu_job_session/);
  assert.match(runner,/accessToken:session\\.access_token/);
  assert.match(runner,/status:"completed"/);
  assert.match(migration,/private\\.vsa_cpu_job_sessions/);
  assert.match(migration,/get_vsa_cpu_job_session/);
  assert.match(migration,/clear_vsa_cpu_job_session/);
  assert.match(migration,/reserve_vsa_9apes_runner_minutes/);
});
test("the renderer's existing Speechify and rig capability claims remain explicitly unverified",()=>{
  const worker=read("cpu-render-worker/server.mjs");
  assert.match(worker,/testedSpeechifyDialogue: false/);
  assert.match(worker,/testedRigMotion: false/);
});
test("9apes monthly reservation matches the agreed 2,900-minute application stop limit",()=>{
  const migration=read("supabase/migrations/202612030003_9apes_monthly_cap_2900.sql");
  const proxy=read("functions/api/cpu-render.js");
  assert.match(migration,/monthly_app_cap constant integer := 2900/);
  assert.match(proxy,/2,900 minutos/);
  assert.doesNotMatch(proxy,/2,400 minutos/);
});
test("9apes warm starts reuse cached Playwright and Chromium and report measured timings",()=>{
  const workflow=fs.readFileSync(path.join(root,"../.github/workflows/9apes-on-demand-cpu-render.yml"),"utf8");
  assert.match(workflow,/node_modules\/playwright\/package\.json/);
  assert.match(workflow,/chromium\.executablePath\(\)/);
  assert.match(workflow,/playwright install-deps chromium/);
  assert.doesNotMatch(workflow,/playwright install --with-deps chromium/);
  assert.doesNotMatch(workflow,/rm -rf .*node_modules/);
  assert.match(workflow,/queue_wait_seconds/);
  assert.match(workflow,/render_seconds/);
  assert.match(workflow,/GITHUB_STEP_SUMMARY/);
});
