(() => {
  "use strict";
  const MAX_STORY=24000;
  const clean=(value,max=2400)=>String(value??"").trim().slice(0,max);
  function normalizePlan(raw,story){
    if(!raw||!Array.isArray(raw.scenes)||!raw.scenes.length||raw.scenes.length>80)
      throw new Error("El intérprete no devolvió una secuencia de escenas válida. No se usará el analizador antiguo como sustituto.");
    const characters=new Map();
    (Array.isArray(raw.characters)?raw.characters:[]).forEach(item=>{
      const name=clean(item?.name,80);
      if(name)characters.set(name.toLowerCase(),{name,description:clean(item?.description,900),kind:clean(item?.kind,40)||"character"});
    });
    const scenes=raw.scenes.map((scene,index)=>{
      const title=clean(scene?.title,120)||"Escena "+(index+1);
      const description=clean(scene?.description,2400);
      const shots=(Array.isArray(scene?.shots)?scene.shots:[]).slice(0,30).map((shot,shotIndex)=>{
        const dialogues=(Array.isArray(shot?.dialogues)?shot.dialogues:[]).slice(0,40).flatMap(line=>{
          const character=clean(line?.character,80),text=clean(line?.text,1000);
          if(!character||!text)return [];
          if(!characters.has(character.toLowerCase()))characters.set(character.toLowerCase(),{name:character,description:"",kind:"character"});
          return [{character,text}];
        });
        const duration=Number(shot?.durationSeconds??shot?.duration);
        return {
          number:clean(shot?.number,20)||String(index+1)+"."+(shotIndex+1),
          title:clean(shot?.title,120)||"Toma "+(shotIndex+1),
          description:clean(shot?.description,2400),
          duration:Number.isFinite(duration)&&duration>0?duration:null,
          dialogues,
          actions:(Array.isArray(shot?.actions)?shot.actions:[]).slice(0,60).map(action=>({
            actor:clean(action?.actor,80),verb:clean(action?.verb,80),
            target:clean(action?.target,120),manner:clean(action?.manner,180)
          }))
        };
      });
      const sceneDialogues=(Array.isArray(scene?.dialogues)?scene.dialogues:[]).slice(0,40).flatMap(line=>{
        const character=clean(line?.character,80),text=clean(line?.text,1000);
        if(!character||!text)return [];
        if(!characters.has(character.toLowerCase()))characters.set(character.toLowerCase(),{name:character,description:"",kind:"character"});
        return [{character,text}];
      });
      if(!shots.length)shots.push({number:String(index+1)+".1",title,description,duration:null,dialogues:sceneDialogues});
      else if(sceneDialogues.length&&!shots.some(shot=>shot.dialogues.length))shots[0].dialogues=sceneDialogues;
      const duration=Number(scene?.durationSeconds??scene?.duration);
      const types=[...new Set((Array.isArray(scene?.types)?scene.types:[]).map(v=>clean(v,50).toLowerCase()).filter(Boolean))];
      return {
        number:index+1,title,description,semanticDescription:[title,description].filter(Boolean).join(" "),
        duration:Number.isFinite(duration)&&duration>0?duration:null,
        dialogues:sceneDialogues,shots,types,labels:types,
        mood:clean(scene?.mood,60)||"cinematografico",
        characters:(Array.isArray(scene?.characters)?scene.characters:[]).map(v=>clean(typeof v==="string"?v:v?.name,80)).filter(Boolean),
        actions:(Array.isArray(scene?.actions)?scene.actions:[]).slice(0,60).map(action=>({
          actor:clean(action?.actor,80),verb:clean(action?.verb,80),
          target:clean(action?.target,120),manner:clean(action?.manner,180),
          start:clean(action?.start,80),end:clean(action?.end,80)
        }))
      };
    });
    const shotsTotal=scenes.reduce((n,scene)=>n+scene.shots.length,0);
    const counts={};scenes.forEach(scene=>scene.types.forEach(type=>counts[type]=(counts[type]||0)+1));
    return {
      schemaVersion:1,source:"cloudflare-workers-ai-semantic-interpreter",
      model:raw.model||"@cf/meta/llama-3.2-1b-instruct",
      rawText:story,globalInstructions:clean(raw.globalInstructions,1800),
      characters:[...characters.values()],scenes,total:scenes.length,shotsTotal,
      hasDialogue:scenes.some(scene=>scene.shots.some(shot=>shot.dialogues.length)),counts
    };
  }
  async function analyze(story){
    const original=String(story??"").trim();
    if(original.length<30)throw new Error("Escribe una historia de al menos 30 caracteres.");
    if(original.length>MAX_STORY)throw new Error("El guion supera el límite de 24,000 caracteres.");
    const source=clean(original,MAX_STORY);
    if(typeof window.VSAGetSessionToken!=="function")throw new Error("Inicia sesión para utilizar el intérprete semántico gratuito.");
    const token=await window.VSAGetSessionToken();
    const response=await fetch("/api/jobs",{
      method:"POST",headers:{"content-type":"application/json",authorization:"Bearer "+token},
      body:JSON.stringify({action:"interpret_story",story:source})
    });
    const result=await response.json().catch(()=>({}));
    if(!response.ok||!result.ok)
      throw new Error(result.message||result.error||"No fue posible interpretar el guion. No se generará un plan incompleto.");
    return normalizePlan(result.plan,source);
  }
  window.VSASemanticInterpreter={analyze,normalizePlan,version:"semantic1"};
})();