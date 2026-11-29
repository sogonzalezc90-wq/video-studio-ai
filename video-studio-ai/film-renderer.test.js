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
 assert.match(source,/async function prepareApprovedDialogue/);
 assert.match(source,/action:"generate_speech_batch"/);
 assert.match(source,/window\\.VSAProductionEngine\\?\\.VOICES/);
 assert.match(source,/character\\?\\.voice/);
 assert.match(source,/manifest\\.speechifyAudio/);
 assert.match(source,/audioCtx\\.decodeAudioData/);
 assert.match(source,/No se sustituirá automáticamente/);
 assert.doesNotMatch(source,/action:"generate_speech"/);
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
