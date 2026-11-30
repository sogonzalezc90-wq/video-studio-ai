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

test("the VM worker disables GPU, validates master frames, and uploads to private video storage", () => {
  const worker = read("cpu-render-worker/server.mjs");
  assert.match(worker, /--disable-gpu/);
  assert.match(worker, /--use-gl=swiftshader/);
  assert.match(worker, /maxDurationSeconds: 1200/);
  assert.match(worker, /image\?\.id/);
  assert.match(worker, /image\.storagePath/);
  assert.match(worker, /storage\/v1\/object\/video-renders/);
  assert.match(worker, /gpu: false/);
  assert.match(worker, /x-vsa-user-id/);
  assert.match(worker, /job_not_owned/);
});
