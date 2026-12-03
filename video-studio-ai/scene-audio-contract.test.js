const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");
const vm=require("node:vm");

const context={window:{}};
vm.runInNewContext(fs.readFileSync(path.join(__dirname,"public/scene-engine.js"),"utf8"),context);
const engine=context.window.VSASceneEngine;

test("production does not infer music or effects from unparenthesized story actions",()=>{
  const analysis=engine.analyze([
    "ESCENA 1 — CIRCUITO",
    "TOMA 1.1 — Carrera",
    "Un automóvil acelera, derrapa y una patrulla se aproxima con sirenas."
  ].join("\n"));
  const plan=engine.buildProductionPlan(analysis,15,15);
  assert.deepEqual(Array.from(plan.segments[0].audioCues),[]);
  assert.match(plan.segments[0].audioPrompt,/Sin música ni efectos añadidos/);
  assert.equal(plan.segments[0].audioSources.length,1);
  assert.equal(plan.segments[0].audioSources[0].offsetSeconds,0);
  assert.equal(plan.segments[0].audioSources[0].durationSeconds,15);
});

test("only explicit parenthesized directions activate the requested sound cues",()=>{
  const analysis=engine.analyze([
    "ESCENA 1 — CIRCUITO",
    "TOMA 1.1 — Persecución",
    "Un automóvil recorre la pista. (Música instrumental original de acción). (Motor acelerando y cambios de velocidad). (Neumáticos derrapando en curvas)."
  ].join("\n"));
  const plan=engine.buildProductionPlan(analysis,15,15);
  assert.ok(plan.segments[0].audioCues.includes("engine"));
  assert.ok(plan.segments[0].audioCues.includes("skid"));
  assert.match(plan.segments[0].audioPrompt,/Música instrumental original de acción/);
  assert.match(plan.segments[0].audioPrompt,/Motor acelerando/);
});

test("per-shot audio source ranges cover the segment without moving a cue into another shot",()=>{
  const analysis=engine.analyze([
    "ESCENA 1 — CASA",
    "TOMA 1.1 — Puerta (5 segundos)",
    "(Puerta cerrándose).",
    "TOMA 1.2 — Ventana (10 segundos)",
    "Un personaje mira hacia afuera sin sonidos adicionales."
  ].join("\n"));
  const plan=engine.buildProductionPlan(analysis,15,15);
  const sources=plan.segments[0].audioSources;
  assert.equal(sources.length,2);
  assert.equal(sources[0].offsetSeconds,0);
  assert.equal(sources[0].durationSeconds,5);
  assert.equal(sources[1].offsetSeconds,5);
  assert.equal(sources[1].durationSeconds,10);
  assert.match(sources[0].text,/Puerta cerrándose/);
  assert.doesNotMatch(sources[1].text,/Puerta cerrándose/);
  assert.ok(Math.abs(sources.reduce((sum,row)=>sum+row.durationSeconds,0)-15)<0.001);
});

test("engine ignition is a one-shot recording and does not duplicate the running-engine loop",()=>{
  const analysis=engine.analyze([
    "ESCENA 1 — TALLER",
    "TOMA 1.1 — Arranque",
    "(Motor arrancando y encendido del automóvil)."
  ].join("\n"));
  const plan=engine.buildProductionPlan(analysis,15,15);
  assert.deepEqual(Array.from(plan.segments[0].audioCues),["engine_start"]);
  const audioContext={window:{}};
  vm.runInNewContext(fs.readFileSync(path.join(__dirname,"public/natural-audio.js"),"utf8"),audioContext);
  assert.deepEqual(Array.from(audioContext.window.VSANaturalAudio.assetKeys(["engine_start"])),["engine_start"]);
});

test("stores contextual sound cues on their exact shot audio source",()=>{
  const analysis=engine.analyze([
    "ESCENA 1 — TALLER",
    "TOMA 1.1 — Reparación (5 segundos)",
    "(Herramientas de taller y motor de automóvil).",
    "TOMA 1.2 — Conversación (10 segundos)",
    "Dos personas conversan sin sonidos adicionales."
  ].join("\n"));
  const plan=engine.buildProductionPlan(analysis,15,15);
  const sources=plan.segments[0].audioSources;
  assert.deepEqual(Array.from(sources[0].cues),["workshop","engine"]);
  assert.deepEqual(Array.from(sources[1].cues),[]);
  assert.equal(sources[0].offsetSeconds,0);
  assert.equal(sources[0].durationSeconds,5);
  assert.equal(sources[1].offsetSeconds,5);
  assert.equal(sources[1].durationSeconds,10);
});

test("the sound library maps real cues and reports unsupported cues explicitly",()=>{
  const source=fs.readFileSync(path.join(__dirname,"public/natural-audio.js"),"utf8");
  const context={window:{}};
  vm.runInNewContext(source,context);
  assert.deepEqual(Array.from(context.window.VSANaturalAudio.unsupportedCues(["engine","workshop","siren"])),[]);
  assert.deepEqual(Array.from(context.window.VSANaturalAudio.unsupportedCues(["engine","skid","impact"])),["skid","impact"]);
});

test("unsupported requested sound effects are rejected instead of replaced with synthetic noise",()=>{
  const audio=fs.readFileSync(path.join(__dirname,"public/natural-audio.js"),"utf8");
  assert.match(audio,/function unsupportedCues/);
  assert.match(audio,/grabaciones reales licenciadas/);
  assert.match(audio,/no sustituirlos por pitidos ni ruido sintético/);
  const renderer=fs.readFileSync(path.join(__dirname,"public/film-renderer.js"),"utf8");
  assert.match(renderer,/VSANaturalAudio\.verifyAssets\(naturalCues\)/);
  assert.doesNotMatch(renderer,/function cueTone/);
});

test("long-film renderer does not add a global score or reuse legacy inferred cues",()=>{
  const renderer=fs.readFileSync(path.join(__dirname,"public/film-renderer.js"),"utf8");
  assert.match(renderer,/const musicDirective=directives\.find/);
  assert.match(renderer,/Array\.isArray\(segment\.audioSources\)/);
  assert.doesNotMatch(renderer,/for\(let t=0,n=0;t<manifest\.targetSeconds/);
});

test("renderer schedules sound cues at their own shot offsets rather than across the full segment",()=>{
  const source=fs.readFileSync(path.join(__dirname,"public/film-renderer.js"),"utf8");
  assert.match(source,/source\.cues/);
  assert.match(source,/const cueStart=segmentStart\+offset/);
  assert.match(source,/natural\.play\(master,cue,cueStart,span,level\)/);
  assert.doesNotMatch(source,/natural\.play\(master,cue,segmentStart,duration,level\)/);
});

test("environmental ambience is included only when the location sound is explicitly parenthesized",()=>{
  const quiet=engine.buildProductionPlan(engine.analyze([
    "ESCENA 1 — ZOOLÓGICO",
    "TOMA 1.1 — Recinto",
    "Leones y aves se encuentran en el recinto."
  ].join("\n")),15,15);
  assert.deepEqual(Array.from(quiet.segments[0].audioCues),[]);
  const directed=engine.buildProductionPlan(engine.analyze([
    "ESCENA 1 — ZOOLÓGICO",
    "TOMA 1.1 — Recinto",
    "Leones y aves se encuentran en el recinto. (Ambiente natural de zoológico con aves y animales a distancia)."
  ].join("\n")),15,15);
  assert.ok(directed.segments[0].audioCues.includes("zoo"));
});
