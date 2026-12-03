(() => {
  "use strict";
  const $=id=>document.getElementById(id);
  const setMessage=(text,error=false)=>{
    const el=$("video-message");
    if(el){el.textContent=text;el.style.color=error?"var(--danger, #ffaaa3)":"var(--gold-bright, #f0cf8a)";}
  };
  async function createVideo(){
    const button=$("create-video-btn");
    try{
      const duration=Number($("video-duration")?.value)||0;
      if(!Number.isInteger(duration)||duration<15||duration>1200)
        throw new Error("La duración debe estar entre 15 segundos y 20 minutos.");
      if(typeof window.VSAProduce2DFilm!=="function")
        throw new Error("El motor central de producción 2D no terminó de cargar. Actualiza la página e inténtalo de nuevo.");
      button.disabled=true;button.textContent="Preparando película 2D remota…";
      setMessage("Interpretando semánticamente el guion, verificando imágenes maestras y preparando el renderizador MP4 por software…");
      await window.VSAProduce2DFilm();
      setMessage("La producción 2D terminó. Reproduce y descarga el MP4.");
    }catch(error){setMessage(error.message||"No se pudo producir el video 2D.",true);}
    finally{button.disabled=false;button.textContent="Crear video gratis";}
  }
  const analyzeButton=$("analyze-story-btn");
  if(analyzeButton)analyzeButton.addEventListener("click",async()=>{
    const story=$("video-story")?.value.trim()||"",panel=$("scene-analysis");
    if(!story){panel.textContent="Escribe o pega una historia para analizarla.";return;}
    analyzeButton.disabled=true;panel.textContent="Interpretando personajes, acciones, objetos, diálogos y continuidad…";
    try{
      const result=await window.VSASemanticInterpreter.analyze(story);
      panel.replaceChildren();
      const heading=document.createElement("p");
      heading.textContent="Intérprete semántico · "+result.total+" escenas · "+result.shotsTotal+" tomas · "+result.characters.length+" personajes/entidades"+(result.hasDialogue?" · diálogos literales conservados.":".");
      panel.append(heading);
      result.scenes.forEach(scene=>{
        const item=document.createElement("div");
        item.style.cssText="padding:10px;margin:8px 0;border:1px solid rgba(140,160,190,.25);border-radius:10px";
        const title=document.createElement("strong");title.textContent=scene.title+" · "+scene.mood;
        const description=document.createElement("p");description.textContent=scene.description;
        const actions=document.createElement("small");
        actions.textContent=scene.actions.length?scene.actions.map(action=>[action.actor,action.verb,action.target].filter(Boolean).join(" ")).join(" · "):"Acciones descritas en las tomas";
        item.append(title,description,actions);panel.append(item);
      });
    }catch(error){panel.textContent=error.message||"No se pudo interpretar la historia.";}
    finally{analyzeButton.disabled=false;}
  });
  const button=$("create-video-btn");
  if(button)button.addEventListener("click",createVideo);
})();