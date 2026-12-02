const test=require("node:test");
const assert=require("node:assert/strict");
const vm=require("node:vm");
const fs=require("node:fs");
const read=path=>fs.readFileSync(path,"utf8");
const context={window:{},Map,Promise,Error,Math,String,Array,Object};
vm.runInNewContext(read("public/pose-rig-engine.js"),context);
vm.runInNewContext(read("public/motion-engine.js"),context);
vm.runInNewContext(read("public/film-renderer.js"),context);

test("registers master compositor, CPU rig and MP4 renderer",()=>{
 assert.equal(typeof context.window.VSAMotionEngine.draw,"function");
 assert.equal(typeof context.window.VSARigEngine.draw,"function");
 assert.equal(typeof context.window.VSARigEngine.buildVisemes,"function");
 assert.equal(typeof context.window.VSAFilmRenderer.renderFilm,"function");
});
test("Speechify audio is cached and approved dialogue is not rewritten",()=>{
 const source=read("public/film-renderer.js");
 for(const part of ["async function prepareApprovedDialogue",'action:"generate_speech_batch"',"window.VSAProductionEngine?.VOICES","character?.voice","manifest.speechifyAudio","audioCtx.decodeAudioData","segment.visemeTracks"])
   assert.ok(source.includes(part),part);
 assert.ok(!source.includes('action:"generate_speech"'));
});
test("music and ambience are scheduled only from explicit scene directions",()=>{
 const source=read("public/film-renderer.js");
 for(const part of ["function cueMusicPluck","function scheduleOriginalMusic","const musicDirective=directives.find","natural.play(master,cue,cueStart,span,level)","limiter.threshold.value=-10"])
   assert.ok(source.includes(part),part);
 assert.ok(!source.includes("cueNoise(audioCtx,master"));
 assert.ok(!source.includes("cueMurmur(audioCtx,master"));
});
test("original instrumental music uses layered chords, bass and melody only on explicit music directions",()=>{
 const source=read("public/film-renderer.js");
 assert.match(source,/function scheduleOriginalMusic/);
 assert.match(source,/const chord=\[root,root\*third,root\*1\.4983\]/);
 assert.match(source,/const bass=ctx\.createOscillator/);
 assert.match(source,/if\(musicDirective\)scheduleOriginalMusic/);
 assert.match(source,/!\/\(sin música\|sin musica\|no music\)\/i\.test/);
});

test("real sound assets are validated before any missing Speechify speech is generated",()=>{
 const source=read("public/film-renderer.js");
 const renderEntry=source.slice(source.indexOf("async function renderFilm(manifest,status,options={})"));
 assert.ok(renderEntry.indexOf("await window.VSANaturalAudio.verifyAssets(naturalCues)")<renderEntry.indexOf("prepareApprovedDialogue(manifest,segments,audioCtx,status)"));
});

test("approved Speechify buffers are mixed into the audio track at their exact segment times",()=>{
 const source=read("public/film-renderer.js");
 assert.match(source,/const dialogueBus=audioCtx\.createGain\(\)/);
 assert.match(source,/dialogueBuffers\.get\(segment\.id\+":"\+index\)/);
 assert.match(source,/voiceSource\.start\(startAt\)/);
 assert.match(source,/startAt\+buffer\.duration>manifest\.targetSeconds\+\.05/);
 assert.match(source,/segmentStart=elapsed/);
 assert.doesNotMatch(source,/segmentStart=elapsed\+\.08/);
});

test("offline audio duration matches the requested film duration exactly",()=>{
 const source=read("public/film-renderer.js");
 assert.match(source,/OfflineAudioContext\(1,Math\.ceil\(manifest\.targetSeconds\*sampleRate\),sampleRate\)/);
 assert.doesNotMatch(source,/manifest\.targetSeconds\+\.35/);
});

test("master frame is loaded by persistent ID and storage path without regeneration",()=>{
 const renderer=read("public/film-renderer.js"),motion=read("public/motion-engine.js"),ui=read("public/production-ui.js");
 for(const part of ["image?.id","image?.storagePath","No se generará ni sustituirá durante la exportación"])
   assert.ok(renderer.includes(part),part);
 assert.ok(motion.includes("prepareSegment(segment,masterFrame)"));
 assert.ok(motion.includes("ctx.drawImage(background"));
 assert.ok(!/zoom|panX|panY|createLinearGradient/.test(motion));
 assert.ok(!renderer.includes("segment.assets.video?.url"));
 assert.ok(ui.includes("const pending=manifest.segments.filter(segment=>!segment.assets?.image);"));
});
test("renderer encodes frames offline with software WebCodecs",()=>{
 const source=read("public/film-renderer.js");
 for(const part of ["OfflineAudioContext","mediabunny@1.66.5","new CanvasSource","new AudioBufferSource",'hardwareAcceleration:"prefer-software"'])
   assert.ok(source.includes(part),part);
 assert.ok(!/MediaRecorder|requestAnimationFrame|VSAConvertToMp4/.test(source));
});
test("viseme generation preserves Spanish vowel and consonant classes",()=>{
 const result=context.window.VSARigEngine.buildVisemes("Hola mundo",1.2);
 assert.ok(result.length>0);assert.equal(result[0].start,0);
 assert.ok(Math.abs(result[result.length-1].end-1.2)<0.001);
 assert.ok(result.some(item=>item.viseme==="A"));assert.ok(result.some(item=>item.viseme==="O"));
});

test("compositor draws the exact assigned master-frame object and passes it to rig extraction",async()=>{
 let preparedSource=null,drawnSource=null;
 const rigEngine={
  prepareSegment:async(segment,masterFrame)=>{preparedSource=masterFrame;return {background:masterFrame,rigs:[]};},
  draw:()=>{}
 };
 const context={window:{VSARigEngine:rigEngine},Image:function(){}};
 vm.runInNewContext(read("public/motion-engine.js"),context);
 const masterFrame={width:1280,height:720,naturalWidth:1280,naturalHeight:720,marker:"assigned-master-frame"};
 const calls=[];
 const ctx={
  save(){},restore(){},setTransform(){},fillRect(){},
  drawImage(image){drawnSource=image;calls.push(image);}
 };
 const canvas={width:1280,height:720};
 await context.window.VSAMotionEngine.draw(ctx,canvas,{id:"seg-0001",assets:{image:{url:"https://example.invalid/master.png"}}},0,masterFrame);
 assert.equal(preparedSource,masterFrame);
 assert.equal(drawnSource,masterFrame);
 assert.equal(calls.length,1);
});

test("renderer refuses to export a static master frame without an animatable rig",()=>{
 const source=read("public/film-renderer.js");
 assert.match(source,/options\.allowStaticFixture/);
 assert.match(source,/no se detectó ningún rig animable/);
});

test("motion preflight refuses still-frame exports when an expected character or speaking face is missing",()=>{
 const source=read("public/film-renderer.js");
 assert.ok(source.includes("const expectedNames="));
 assert.ok(source.includes("const facialRigs="));
 assert.ok(source.includes("requieren rigs especializados"));
 assert.ok(source.includes("evitar labios sin sincronía"));
});
