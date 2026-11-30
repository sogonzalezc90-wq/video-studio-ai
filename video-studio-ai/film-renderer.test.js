const test=require("node:test");
const assert=require("node:assert/strict");
const vm=require("node:vm");
const context={window:{},Map,Promise,Error,Math,String,Array,Object};
vm.runInNewContext(require("node:fs").readFileSync("public/motion-engine.js","utf8"),context);
vm.runInNewContext(require("node:fs").readFileSync("public/film-renderer.js","utf8"),context);
test("registers the browser motion compositor and film renderer without invoking paid services",()=>{
 assert.equal(typeof context.window.VSAMotionEngine.draw,"function");
 assert.equal(typeof context.window.VSAFilmRenderer.renderFilm,"function");
});


test("2D film renderer prepares and caches approved Speechify dialogue without changing voice assignments",()=>{
 const source=require("node:fs").readFileSync("public/film-renderer.js","utf8");
 assert.ok(source.includes("async function prepareApprovedDialogue"));
 assert.ok(source.includes('action:"generate_speech_batch"'));
 assert.ok(source.includes("window.VSAProductionEngine?.VOICES"));
 assert.ok(source.includes("character?.voice"));
 assert.ok(source.includes("manifest.speechifyAudio"));
 assert.ok(source.includes("audioCtx.decodeAudioData"));
 assert.ok(source.includes("no se sustituirá automáticamente"));
 assert.ok(!source.includes('action:"generate_speech"'));
});
test("long-film renderer only adds a score when a shot explicitly requests music",()=>{
 const source=require("node:fs").readFileSync("public/film-renderer.js","utf8");
 assert.match(source,/function cueMusicPluck/);
 assert.match(source,/const musicDirective=directives\.find/);
 assert.doesNotMatch(source,/for\(let t=0,n=0;t<manifest\.targetSeconds/);
 assert.match(source,/limiter\.threshold\.value=-10/);
});


test("long-film ambience comes from the recorded sound library rather than synthetic noise",()=>{
 const source=require("node:fs").readFileSync("public/film-renderer.js","utf8");
 assert.match(source,/window\.VSANaturalAudio\.load/);
 assert.match(source,/natural\.play\(master,cue,segmentStart,duration,level\)/);
 assert.doesNotMatch(source,/cueNoise\(audioCtx,master/);
 assert.doesNotMatch(source,/cueMurmur\(audioCtx,master/);
});

test("2D renderer requires the project's original master image and never renders neural/video clips",()=>{
 const renderer=require("node:fs").readFileSync("public/film-renderer.js","utf8");
 const ui=require("node:fs").readFileSync("public/production-ui.js","utf8");
 assert.match(renderer,/falta la imagen maestra original del proyecto/);
 assert.ok(renderer.includes("window.VSAMotionEngine.draw(ctx,canvas,segment,progress,background)"));
 assert.doesNotMatch(renderer,/segment\\.assets\\.video\\?\\.url/);
 assert.doesNotMatch(ui,/Wan 2\\.2|Kaggle GPU|Generar película con movimiento real/);
 assert.doesNotMatch(ui,/Clip de video \\(opcional\\)/);
 assert.match(ui,/const pending=manifest\\.segments\\.filter\\(segment=>!segment\\.assets\\?\\.image\\)/);
});
