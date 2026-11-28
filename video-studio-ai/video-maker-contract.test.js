const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");

const maker = fs.readFileSync("public/video-maker.js", "utf8");
const app = fs.readFileSync("public/app.js", "utf8");
const html = fs.readFileSync("public/index.html", "utf8");
const production = fs.readFileSync("public/production-ui.js", "utf8");

test("short-video renderer never regenerates or reassigns approved Speechify dialogue", () => {
  assert.doesNotMatch(maker, /loadDialogueVoices/);
  assert.doesNotMatch(maker, /action:"generate_speech"/);
  assert.match(maker, /no puede regenerar ni sustituir diálogos Speechify aprobados/);
  assert.match(maker, /envíalo por Wan 2\.2/);
});

test("short-video audio uses the contextual scene engine, not a synthetic ambient bed", () => {
  assert.match(maker, /VSASceneEngine\.analyze/);
  assert.match(maker, /VSASceneEngine\.buildAudio/);
  assert.doesNotMatch(maker, /makeAmbientAudio/);
  assert.doesNotMatch(maker, /createOscillator\(\)/);
});

test("production sends saved Speechify assets to Wan 2.2 without regenerating them", () => {
  assert.match(production, /speechAudioPaths/);
  assert.match(production, /speechAudioBatchId/);
  assert.match(production, /Wan 2\.2/);
  assert.match(app, /VSAGetSessionToken/);
});

test("Create Video routes long films through the preparation and Wan 2.2 queue", () => {
  assert.match(maker, /VSAEnsureFilmReadyAndQueue/);
  assert.match(maker, /await window\.VSAEnsureFilmReadyAndQueue\(\)/);
});

test("short renderer creates a downloadable MP4 when browser conversion is available", () => {
  assert.match(maker, /convertToMp4\(webmBlob\)/);
  assert.match(maker, /video\/mp4/);
  assert.match(maker, /link\.download="video-studio-ai\."+extension/);
  assert.match(maker, /se conserva WebM/);
});

test("short-video renderer tells the user when the script has no spoken dialogue", () => {
  assert.match(maker, /No se detectaron líneas de diálogo/);
  assert.match(maker, /Personaje: texto/);
});

test("the obsolete global voice selector is not exposed in the studio UI", () => {
  assert.doesNotMatch(html, /id="video-voice"/);
});
