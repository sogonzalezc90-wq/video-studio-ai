const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");

const maker = fs.readFileSync("public/video-maker.js", "utf8");
const app = fs.readFileSync("public/app.js", "utf8");
const jobs = fs.readFileSync("functions/api/jobs.js", "utf8");
const ui = fs.readFileSync("public/production-ui.js", "utf8");
const renderer = fs.readFileSync("public/film-renderer.js", "utf8");

test("Create Video routes every supported duration through the 2D production engine", () => {
  assert.match(maker, /VSAProduce2DFilm/);
  assert.match(maker, /await window\.VSAProduce2DFilm\(\)/);
  assert.doesNotMatch(maker, /Wan 2\.2|Kaggle|GPU|VSAEnsureFilmReadyAndQueue/);
});

test("the page and renderer use only original project master images, never neural video clips", () => {
  assert.doesNotMatch(ui, /Wan 2\.2|Kaggle GPU|Generar película con movimiento real|Clip de video \(opcional\)/);
  assert.match(ui, /const pending=manifest\.segments\.filter\(segment=>!segment\.assets\?\.image\)/);
  assert.match(renderer, /falta la imagen maestra original del proyecto/);
  assert.doesNotMatch(renderer, /segment\.assets\.video\?\.url/);
  assert.match(renderer, /VSAMotionEngine\.draw/);
});

test("all catalog voices are globally approved and supplied to automatic casting", () => {
  assert.match(app, /const approved=voices\.map\(voice=>voice\.id\)/);
  assert.match(app, /VSAProductionEngine\?\.setVoices\?\.\(voices\)/);
  const engine = fs.readFileSync("public/production-engine.js", "utf8");
  assert.match(engine, /chooseVoiceForCharacter/);
  assert.match(engine, /VOICE_CATALOG/);
});

test("neural and GPU video job creation is disabled at the API boundary", () => {
  assert.match(jobs, /neural_video_disabled/);
  assert.match(jobs, /exclusivamente animación 2D local/);
  assert.match(jobs, /},410\)/);
});

test("2D exports convert the browser-rendered video to MP4 locally", () => {
  assert.match(maker, /window\.VSAConvertToMp4=convertToMp4/);
  assert.match(renderer, /window\.VSAConvertToMp4\(webmBlob\)/);
  assert.match(renderer, /extension:"mp4",mime:"video\/mp4"/);
  assert.match(renderer, /video-studio-ai-pelicula\.mp4/);
});

test("all durations use the same dialogue-preserving Speechify renderer", () => {
  assert.match(ui, /prepareApprovedDialogue|renderFilm/);
  assert.doesNotMatch(maker, /action:"generate_speech"/);
});
