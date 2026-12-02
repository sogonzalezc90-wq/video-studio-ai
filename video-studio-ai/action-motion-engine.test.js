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

test("CPU action interpreter recognizes common dialogue, work and interaction actions",()=>{
 assert.equal(motion.classify("El mecánico repara el motor").action,"work");
 assert.equal(motion.classify("Los hermanos conversan en la cafetería").action,"talk");
 assert.equal(motion.classify("La fruta baila").action,"dance");
 assert.equal(motion.classify("El personaje se sienta").action,"sit");
 assert.equal(motion.classify("El personaje aplaude").action,"clap");
});
test("idle rigs keep subtle movement and explicit work animates human limbs",()=>{
 assert.notEqual(motion.delta("human","torso","",.25),0);
 assert.notEqual(motion.delta("human","leftUpperArm","repara",.25),0);
 assert.notEqual(motion.delta("human","leftForearm","aplaude",.25),0);
 assert.notEqual(motion.delta("human","leftThigh","baila",.25),0);
 assert.notEqual(motion.delta("robot","leftArm","",.25),0);
});
test("vehicle driving translates the vehicle and rotates its wheels",()=>{
 assert.ok(motion.rootMotion("vehicle","el automóvil acelera",1).x>0);
 assert.ok(motion.delta("vehicle","wheel0","el automóvil acelera",.5)>0);
 assert.equal(motion.classify("El auto derrapa en la curva").action,"skid");
 assert.equal(motion.classify("El auto choca contra una barrera").action,"crash");
 assert.notEqual(motion.delta("vehicle","body","choca",.48),0);
 assert.notEqual(motion.rootMotion("vehicle","derrapa",.25).rotation,0);
});
