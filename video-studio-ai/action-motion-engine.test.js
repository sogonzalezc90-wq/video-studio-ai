const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const source=fs.readFileSync("public/action-motion-engine.js","utf8");
test("action map covers locomotion and object interactions without GPU",()=>{
 for(const action of ["jump","run","walk","fly","swim","drive","roll","turn","wave","point","reach","open","close","breathe","shake","float","blink"])
  assert.ok(source.includes('"'+action+'"'),"missing action "+action);
 assert.ok(!source.includes('delegate:"GPU"'));
});
test("action map dispatches motion by subject part",()=>{
 assert.match(source,/type === "vehicle" && isWheel/);
 assert.match(source,/if \(action === "fly"\)/);
 assert.match(source,/if \(action === "swim"\)/);
 assert.match(source,/if \(action === "wave"\)/);
});