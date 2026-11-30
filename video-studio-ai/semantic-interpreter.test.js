const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const vm=require("node:vm");
const context={window:{},Map,Set,Array,String,Number,Math,Object,Promise,Error};
vm.runInNewContext(fs.readFileSync("public/semantic-interpreter.js","utf8"),context);

test("normalizes a heterogeneous story into one stable semantic schema",()=>{
 const story="Una manzana habla con un automóvil en un taller. La manzana dice: ¡Arranca!";
 const plan=context.window.VSASemanticInterpreter.normalizePlan({
  characters:[{name:"Manzana",kind:"fruit",description:"Manzana roja parlante"},{name:"Auto",kind:"vehicle"}],
  scenes:[{title:"Taller",description:"Un taller iluminado",types:["workshop"],mood:"suspenso",
   characters:["Manzana","Auto"],
   actions:[{actor:"Manzana",verb:"habla",target:"Auto",manner:"con urgencia"}],
   shots:[{title:"Plano conjunto",description:"Ambos frente al auto",actions:[{actor:"Manzana",verb:"señala",target:"motor"}],
    dialogues:[{character:"Manzana",text:"¡Arranca!"}]}]}]
 },story);
 assert.equal(plan.schemaVersion,1);
 assert.equal(plan.characters.length,2);
 assert.equal(plan.scenes[0].shots[0].dialogues[0].text,"¡Arranca!");
 assert.equal(plan.scenes[0].actions[0].target,"Auto");
 assert.equal(plan.scenes[0].shots[0].actions[0].verb,"señala");
 assert.equal(plan.shotsTotal,1);
});

test("rejects missing or excessive semantic scene output instead of reverting to regex analysis",()=>{
 assert.throws(()=>context.window.VSASemanticInterpreter.normalizePlan({scenes:[]},"x"),/secuencia de escenas válida/);
 assert.throws(()=>context.window.VSASemanticInterpreter.normalizePlan({scenes:Array.from({length:81},()=>({shots:[{}]}))},"x"),/secuencia de escenas válida/);
});

test("preserves literal dialogue text and character names without editorial changes",()=>{
 const plan=context.window.VSASemanticInterpreter.normalizePlan({
  characters:[{name:"Propietario"}],
  scenes:[{title:"Taller",shots:[{dialogues:[{character:"Propietario",text:"No cambies ni una palabra: ¡enciéndelo!"}]}]}]
 },"Propietario: No cambies ni una palabra: ¡enciéndelo!");
 assert.equal(plan.scenes[0].shots[0].dialogues[0].text,"No cambies ni una palabra: ¡enciéndelo!");
 assert.ok(plan.characters.some(character=>character.name==="Propietario"));
});
