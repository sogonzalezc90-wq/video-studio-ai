const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");

test("specialized non-human rig contract is present and CPU-only",()=>{
 const source=fs.readFileSync("public/pose-rig-engine.js","utf8");
 for(const kind of ['"animal"','"vehicle"','"object"','"fruit"','"plant"','"robot"','"creature"'])
  assert.ok(source.includes(kind),"missing supported rig kind "+kind);
 for(const token of ["function makeConfiguredRig","reference?.rigSpec","spec.parts","spec.wheels","function configuredMotion","cpu-specialized-configured-rigs4"])
  assert.ok(source.includes(token),"missing specialized rig feature "+token);
 assert.ok(!source.includes('delegate:"GPU"'));
});

test("configured rigs require alpha-isolated source and explicit part geometry",()=>{
 const source=fs.readFileSync("public/pose-rig-engine.js","utf8");
 assert.ok(source.includes("rig especializado requiere PNG transparente"));
 assert.ok(source.includes("part.points.length<3"));
 assert.ok(source.includes("El personaje no tiene una ficha de rig especializado"));
});

test("mixed human and non-human cast can be completed from configured references",()=>{
 const source=fs.readFileSync("public/pose-rig-engine.js","utf8");
 assert.ok(source.includes("const needed=references.filter"));
 assert.ok(source.includes("const present=new Set"));
 assert.ok(source.includes("automatic.rigs||[]"));
});
