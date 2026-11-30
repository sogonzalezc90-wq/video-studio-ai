(() => {
  const $ = (id) => document.getElementById(id);
  const setMessage = (text, error=false) => {
    const el=$("video-message");
    if(el){el.textContent=text;el.style.color=error?"var(--danger, #ffaaa3)":"var(--gold-bright, #f0cf8a)";}
  };

  function chooseRecorderType(){
    const types=["video/webm;codecs=vp9,opus","video/webm;codecs=vp8,opus","video/webm"];
    return types.find(type=>window.MediaRecorder?.isTypeSupported(type))||"";
  }

  function drawCinematicFrame(ctx, canvas, image, progress){
    const cw=canvas.width,ch=canvas.height;
    const scale=Math.max(cw/image.width,ch/image.height);
    const zoom=1.02+0.10*progress;
    const w=image.width*scale*zoom,h=image.height*scale*zoom;
    const driftX=Math.sin(progress*Math.PI*2)*cw*0.018;
    const driftY=-progress*ch*0.025;
    ctx.fillStyle="#07162c";
    ctx.fillRect(0,0,cw,ch);
    ctx.drawImage(image,(cw-w)/2+driftX,(ch-h)/2+driftY,w,h);
    const shade=ctx.createLinearGradient(0,0,0,ch);
    shade.addColorStop(0,"rgba(3,12,28,0.08)");
    shade.addColorStop(1,"rgba(3,12,28,0.34)");
    ctx.fillStyle=shade;
    ctx.fillRect(0,0,cw,ch);
  }

  async function convertToMp4(webmBlob){
    const {FFmpeg}=await import("https://cdn.jsdelivr.net/npm/@ffmpeg/ffmpeg@0.12.10/dist/esm/index.js");
    const {toBlobURL}=await import("https://cdn.jsdelivr.net/npm/@ffmpeg/util@0.12.1/dist/esm/index.js");
    const ffmpeg=new FFmpeg();
    const base="https://cdn.jsdelivr.net/npm/@ffmpeg/core@0.12.6/dist/esm";
    await ffmpeg.load({
      coreURL:await toBlobURL(base+"/ffmpeg-core.js","text/javascript"),
      wasmURL:await toBlobURL(base+"/ffmpeg-core.wasm","application/wasm")
    });
    await ffmpeg.writeFile("input.webm",new Uint8Array(await webmBlob.arrayBuffer()));
    const exitCode=await ffmpeg.exec([
      "-i","input.webm","-c:v","libx264","-preset","ultrafast","-pix_fmt","yuv420p",
      "-c:a","aac","-b:a","128k","-movflags","+faststart","output.mp4"
    ]);
    if(exitCode!==0) throw new Error("No fue posible convertir el clip a MP4 en este navegador.");
    const data=await ffmpeg.readFile("output.mp4");
    return new Blob([data],{type:"video/mp4"});
  }

  window.VSAConvertToMp4=convertToMp4;

  async function createVideo(){
    const button=$("create-video-btn");
    try{
      const duration=Number($("video-duration").value)||0;
      if(!Number.isInteger(duration)||duration<15||duration>1200)
        throw new Error("La duración debe estar entre 15 segundos y 20 minutos.");
      if(typeof window.VSAProduce2DFilm!=="function")
        throw new Error("El módulo de producción 2D no terminó de cargar. Actualiza la página e inténtalo de nuevo.");
      button.disabled=true;
      button.textContent="Produciendo película 2D…";
      setMessage("Interpretando el guion, preparando las imágenes maestras originales y organizando la producción 2D…");
      await window.VSAProduce2DFilm();
      setMessage("La producción 2D terminó. Reproduce y descarga el MP4.");
    }catch(error){
      setMessage(error.message||"No se pudo producir el video 2D.",true);
    }finally{
      button.disabled=false;
      button.textContent="Crear video gratis";
    }
  }

  const analyzeButton=$("analyze-story-btn");
  if(analyzeButton)analyzeButton.addEventListener("click",()=>{
    const story=$("video-story")?.value.trim()||"";
    const panel=$("scene-analysis");
    if(!story){panel.textContent="Escribe o pega una historia para analizarla.";return;}
    const result=window.VSASceneEngine.analyze(story);
    panel.innerHTML="";
    const heading=document.createElement("p");
    heading.textContent="Escenas detectadas: "+result.total+(result.hasDialogue?" · Se detectaron posibles diálogos.":"");
    panel.append(heading);
    result.scenes.forEach(scene=>{
      const item=document.createElement("div");
      item.style.cssText="padding:10px;margin:8px 0;border:1px solid rgba(140,160,190,.25);border-radius:10px";
      const title=document.createElement("strong");title.textContent=scene.title+" · "+scene.mood;
      const description=document.createElement("p");description.textContent=scene.description;
      const tags=document.createElement("small");tags.textContent=scene.labels.length?scene.labels.join(" · "):"Sin efectos específicos detectados";
      item.append(title,description,tags);panel.append(item);
    });
  });


  const button=$("create-video-btn");
  if(button)button.addEventListener("click",createVideo);
})();
