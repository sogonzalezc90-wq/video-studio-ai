const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const vm=require("node:vm");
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
const sandbox={window:{}};
vm.runInNewContext(source,sandbox);
const motion=sandbox.window.VSAActionMotion;
test("semantic action map recognizes Spanish action verbs",()=>{
 const cases=[["corriendo","run"],["camina hacia la puerta","walk"],["salta","jump"],["vuela","fly"],["nada","swim"],["conduce","drive"],["señala","point"],["saluda","wave"],["respira","breathe"],["tiembla","shake"],["parpadea","blink"]];
 for(const [text,expected] of cases)assert.equal(motion.classify(text).action,expected,text);
});
test("subject-specific motion maps drive wheels, wings, fins and limbs",()=>{
 assert.ok(motion.delta("vehicle","wheel0","el auto acelera",.25)>0);
 assert.notEqual(motion.delta("animal","wing_left","el ave vuela",.25),0);
 assert.notEqual(motion.delta("animal","fin_left","el pez nada",.25),0);
 assert.notEqual(motion.delta("human","leftThigh","el personaje corre",.25),0);
});
test("root motion translates subjects according to semantic action and direction",()=>{
 const walk=motion.rootMotion("human","camina hacia la derecha",1);
 const reverse=motion.rootMotion("human","camina hacia atras",1);
 const drive=motion.rootMotion("vehicle","el auto avanza",1);
 const jump=motion.rootMotion("human","salta",.5);
 assert.ok(walk.x>0);
 assert.ok(reverse.x<0);
 assert.ok(drive.x>walk.x);
 assert.ok(jump.y<0);
 assert.equal(motion.rootMotion("human","permanece quieto",.5).x,0);
});
