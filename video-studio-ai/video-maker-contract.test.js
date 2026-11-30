const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const read = path => fs.readFileSync(path, "utf8");

const maker=read("public/video-maker.js"),app=read("public/app.js"),jobs=read("functions/api/jobs.js");
const ui=read("public/production-ui.js"),renderer=read("public/film-renderer.js");
const motion=read("public/motion-engine.js"),semantic=read("public/semantic-interpreter.js");
const rig=read("public/pose-rig-engine.js");

test("Create Video routes every duration through the central semantic 2D engine",()=>{
 assert.ok(maker.includes("VSAProduce2DFilm"));assert.ok(maker.includes("await window.VSAProduce2DFilm()"));
 assert.ok(ui.includes("VSASemanticInterpreter.analyze"));
 assert.doesNotMatch(maker,/Wan 2\.2|Kaggle|GPU|VSAEnsureFilmReadyAndQueue/);
});
test("semantic interpreter uses the free Cloudflare language model and daily quota",()=>{
 assert.ok(semantic.includes('action:"interpret_story"'));
 assert.ok(jobs.includes('@cf/meta/llama-3.2-1b-instruct'));
 assert.ok(jobs.includes('reserveFreeAiQuota(semanticAuth,"interpret")'));
 assert.ok(jobs.includes("semantic_interpretation_failed"));
 assert.ok(semantic.includes("schemaVersion:1"));assert.ok(semantic.includes("actions:"));
});
test("assigned master image is locked as the exact visual source",()=>{
 assert.ok(renderer.includes("image?.id"));assert.ok(renderer.includes("image?.storagePath"));
 assert.ok(renderer.includes("No se generará ni sustituirá durante la exportación"));
 assert.ok(motion.includes("prepareSegment(segment,masterFrame)"));
 assert.ok(motion.includes("ctx.drawImage(background"));
 assert.doesNotMatch(motion,/zoom|panX|panY|createLinearGradient/);
 assert.doesNotMatch(renderer,/segment\.assets\.video\?\.url/);
});
test("renderer uses offline software WebCodecs and removes MediaRecorder and FFmpeg WASM",()=>{
 assert.ok(renderer.includes("OfflineAudioContext"));assert.ok(renderer.includes("mediabunny@1.66.5"));
 assert.ok(renderer.includes("new CanvasSource"));assert.ok(renderer.includes("new AudioBufferSource"));
 assert.ok(renderer.includes('hardwareAcceleration:"prefer-software"'));
 assert.doesNotMatch(renderer,/MediaRecorder|requestAnimationFrame|VSAConvertToMp4/);
 assert.doesNotMatch(maker,/@ffmpeg\/ffmpeg|VSAConvertToMp4|MediaRecorder/);
});
test("CPU pose rig uses rigid limb sprites and viseme timing",()=>{
 assert.ok(rig.includes('delegate:"CPU"'));assert.ok(rig.includes("PoseLandmarker"));
 assert.ok(rig.includes('"leftUpperArm"'));assert.ok(rig.includes('"rightThigh"'));
 assert.ok(rig.includes("drawPart"));assert.ok(rig.includes("buildVisemes"));
 assert.doesNotMatch(rig,/mesh|deform/i);
});
test("all catalog voices remain globally approved and supplied to automatic casting",()=>{
 assert.ok(app.includes("const approved=voices.map(voice=>voice.id)"));
 assert.ok(app.includes("VSAProductionEngine?.setVoices?.(voices)"));
 const engine=read("public/production-engine.js");
 assert.ok(engine.includes("chooseVoiceForCharacter"));assert.ok(engine.includes("VOICE_CATALOG"));
});
test("neural and GPU video job creation remains disabled at the API boundary",()=>{
 assert.ok(jobs.includes("neural_video_disabled"));assert.ok(jobs.includes("La cola antigua de trabajos de video fue retirada"));
 assert.ok(jobs.includes("},410)"));
});
test("dialogue text and Speechify voice assignments remain preserved",()=>{
 assert.ok(renderer.includes("prepareApprovedDialogue"));assert.ok(renderer.includes('action:"generate_speech_batch"'));
 assert.ok(renderer.includes("no se sustituirá automáticamente"));assert.ok(!maker.includes('action:"generate_speech"'));
});
