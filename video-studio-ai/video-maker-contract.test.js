const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");

const maker = fs.readFileSync("public/video-maker.js", "utf8");
const app = fs.readFileSync("public/app.js", "utf8");
const jobs = fs.readFileSync("functions/api/jobs.js", "utf8");
const ui = fs.readFileSync("public/production-ui.js", "utf8");
const renderer = fs.readFileSync("public/film-renderer.js", "utf8");
const motion = fs.readFileSync("public/motion-engine.js", "utf8");
const semantic = fs.readFileSync("public/semantic-interpreter.js", "utf8");
const rig = fs.readFileSync("public/pose-rig-engine.js", "utf8");

test("Create Video routes every duration through the central semantic 2D engine", () => {
  assert.match(maker, /VSAProduce2DFilm/);
  assert.match(maker, /await window\\.VSAProduce2DFilm\\(\\)/);
  assert.match(ui, /VSASemanticInterpreter\\.analyze/);
  assert.doesNotMatch(maker, /Wan 2\\.2|Kaggle|GPU|VSAEnsureFilmReadyAndQueue/);
});

test("the interpreter produces a semantic scene graph using the free Cloudflare language model", () => {
  assert.match(semantic, /action:"interpret_story"/);
  assert.match(jobs, /@cf\\/meta\\/llama-3\\.2-1b-instruct/);
  assert.match(jobs, /reserveFreeAiQuota\\(semanticAuth,"interpret"\\)/);
  assert.match(jobs, /semantic_interpretation_failed/);
  assert.match(semantic, /schemaVersion:1/);
  assert.match(semantic, /actions:/);
  assert.match(semantic, /dialogues/);
});

test("assigned master image is locked as the exact visual source during rendering", () => {
  assert.match(renderer, /image\\?\\.id/);
  assert.match(renderer, /image\\?\\.storagePath/);
  assert.match(renderer, /No se generará ni sustituirá durante la exportación/);
  assert.match(motion, /ctx\\.drawImage\\(masterFrame/);
  assert.doesNotMatch(motion, /zoom|panX|panY|createLinearGradient/);
  assert.doesNotMatch(renderer, /segment\\.assets\\.video\\?\\.url/);
});

test("rendering uses offline WebCodecs and software encoding rather than realtime MediaRecorder and FFmpeg WASM", () => {
  assert.match(renderer, /OfflineAudioContext/);
  assert.match(renderer, /mediabunny@1\\.66\\.5/);
  assert.match(renderer, /new CanvasSource/);
  assert.match(renderer, /new AudioBufferSource/);
  assert.match(renderer, /hardwareAcceleration:"prefer-software"/);
  assert.doesNotMatch(renderer, /MediaRecorder|requestAnimationFrame|VSAConvertToMp4/);
  assert.doesNotMatch(maker, /@ffmpeg\\/ffmpeg|VSAConvertToMp4|MediaRecorder/);
});

test("rig engine uses CPU pose landmarks and rigid cut-out joints without mesh deformation", () => {
  assert.match(rig, /delegate:"CPU"/);
  assert.match(rig, /PoseLandmarker/);
  assert.match(rig, /leftUpperArm/);
  assert.match(rig, /rightThigh/);
  assert.match(rig, /drawPart/);
  assert.match(rig, /buildVisemes/);
  assert.doesNotMatch(rig, /mesh|deform/i);
});

test("all catalog voices remain globally approved and supplied to automatic casting", () => {
  assert.match(app, /const approved=voices\\.map\\(voice=>voice\\.id\\)/);
  assert.match(app, /VSAProductionEngine\\?\\.setVoices\\?\\.\\(voices\\)/);
  const engine = fs.readFileSync("public/production-engine.js", "utf8");
  assert.match(engine, /chooseVoiceForCharacter/);
  assert.match(engine, /VOICE_CATALOG/);
});

test("neural and GPU video job creation remains disabled at the API boundary", () => {
  assert.match(jobs, /neural_video_disabled/);
  assert.match(jobs, /exclusivamente animación 2D local/);
  assert.match(jobs, /},410\\)/);
});

test("dialogue text and Speechify voice assignments are preserved", () => {
  assert.match(renderer, /prepareApprovedDialogue/);
  assert.match(renderer, /action:"generate_speech_batch"/);
  assert.match(renderer, /no se sustituirá automáticamente/);
  assert.doesNotMatch(maker, /action:"generate_speech"/);
});
