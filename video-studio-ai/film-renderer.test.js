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


test("manual film renderer never regenerates already approved Speechify dialogue",()=>{
 const source=require("node:fs").readFileSync("public/film-renderer.js","utf8");
 assert.doesNotMatch(source,/generate_speech_batch/);
 assert.doesNotMatch(source,/getDialogueBuffers/);
 assert.match(source,/no reutiliza los archivos Speechify aprobados/);
 assert.match(source,/segments\.some\(segment=>\(segment\.dialogues\|\|\[\]\)\.length\)/);
});

test("long-film renderer uses real recorded ambience and peak-safe normalized dialogue",()=>{
 const source=require("node:fs").readFileSync("public/film-renderer.js","utf8");
 assert.match(source,/function cueMusicPluck/);
 assert.doesNotMatch(source,/function cueNoise/);
 assert.doesNotMatch(source,/function cueMurmur/);
 assert.doesNotMatch(source,/function cueBirds/);
 assert.doesNotMatch(source,/function cueEngine/);
 assert.match(source,/peak<\.002/);
 assert.match(source,/limiter\.threshold\.value=-10/);
 assert.match(source,/voiceCompressor\.ratio\.value=4/);
});


test("long-film ambience comes from the recorded sound library rather than synthetic noise",()=>{
 const source=require("node:fs").readFileSync("public/film-renderer.js","utf8");
 assert.match(source,/window\.VSANaturalAudio\.load/);
 assert.match(source,/natural\.play\(master,cue,segmentStart,duration,level\)/);
 assert.doesNotMatch(source,/cueNoise\(audioCtx,master/);
 assert.doesNotMatch(source,/cueMurmur\(audioCtx,master/);
});
