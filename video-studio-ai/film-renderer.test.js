const test=require("node:test");
const assert=require("node:assert/strict");
const vm=require("node:vm");
const fs=require("node:fs");
const context={window:{},Map,Promise,Error,Math,String,Array,Object};
vm.runInNewContext(fs.readFileSync("public/pose-rig-engine.js","utf8"),context);
vm.runInNewContext(fs.readFileSync("public/motion-engine.js","utf8"),context);
vm.runInNewContext(fs.readFileSync("public/film-renderer.js","utf8"),context);

test("registers the master-frame compositor, CPU rig and MP4 renderer",()=>{
 assert.equal(typeof context.window.VSAMotionEngine.draw,"function");
 assert.equal(typeof context.window.VSARigEngine.draw,"function");
 assert.equal(typeof context.window.VSARigEngine.buildVisemes,"function");
 assert.equal(typeof context.window.VSAFilmRenderer.renderFilm,"function");
});

test("Speechify audio remains cached and dialogue text and approved voice IDs are not rewritten",()=>{
 const source=fs.readFileSync("public/film-renderer.js","utf8");
 assert.ok(source.includes("async function prepareApprovedDialogue"));
 assert.ok(source.includes('action:"generate_speech_batch"'));
 assert.ok(source.includes("window.VSAProductionEngine?.VOICES"));
 assert.ok(source.includes("character?.voice"));
 assert.ok(source.includes("manifest.speechifyAudio"));
 assert.ok(source.includes("audioCtx.decodeAudioData"));
 assert.ok(source.includes("no se sustituirá automáticamente"));
 assert.ok(source.includes("segment.visemeTracks"));
 assert.ok(!source.includes('action:"generate_speech"'));
});

test("score and environmental sound are scheduled only from explicit scene directions",()=>{
 const source=fs.readFileSync("public/film-renderer.js","utf8");
 assert.match(source,/function cueMusicPluck/);
 assert.match(source,/const musicDirective=directives\\.find/);
 assert.match(source,/natural\\.play\\(master,cue,segmentStart,duration,level\\)/);
 assert.match(source,/limiter\\.threshold\\.value=-10/);
 assert.doesNotMatch(source,/cueNoise\\(audioCtx,master/);
 assert.doesNotMatch(source,/cueMurmur\\(audioCtx,master/);
});

test("master frame is loaded by persistent asset ID and storage path, without regenerated or replaced frames",()=>{
 const renderer=fs.readFileSync("public/film-renderer.js","utf8");
 const motion=fs.readFileSync("public/motion-engine.js","utf8");
 const ui=fs.readFileSync("public/production-ui.js","utf8");
 assert.match(renderer,/image\\?\\.id/);
 assert.match(renderer,/image\\?\\.storagePath/);
 assert.match(renderer,/No se generará ni sustituirá durante la exportación/);
 assert.match(motion,/ctx\\.drawImage\\(masterFrame/);
 assert.doesNotMatch(motion,/zoom|panX|panY|createLinearGradient/);
 assert.doesNotMatch(renderer,/segment\\.assets\\.video\\?\\.url/);
 assert.match(ui,/const pending=manifest\\.segments\\.filter\\(segment=>!segment\\.assets\\?\\.image\\)/);
});

test("renderer encodes frames offline with Mediabunny and software WebCodecs",()=>{
 const source=fs.readFileSync("public/film-renderer.js","utf8");
 assert.match(source,/OfflineAudioContext/);
 assert.match(source,/mediabunny@1\\.66\\.5/);
 assert.match(source,/new CanvasSource/);
 assert.match(source,/new AudioBufferSource/);
 assert.match(source,/hardwareAcceleration:"prefer-software"/);
 assert.doesNotMatch(source,/MediaRecorder|requestAnimationFrame|VSAConvertToMp4/);
});
