(() => {
  "use strict";
  const $=id=>document.getElementById(id);
  const shortButton=$("plan-short-btn"),panel=$("segment-workspace");
  const segmentDurationSelect=$("production-segment-duration"),filmDurationSelect=$("production-film-duration"),videoDurationSelect=$("video-duration");
  if(!shortButton||!panel||!window.VSAProductionEngine||!window.VSASemanticInterpreter)return;
  let availableAssets=[];
  const formatTime=seconds=>{const n=Math.floor(seconds),m=Math.floor(n/60),s=n%60;return m+":"+String(s).padStart(2,"0");};
  const addText=(parent,tag,value,className)=>{const node=document.createElement(tag);node.textContent=value;if(className)node.className=className;parent.append(node);return node;};
  async function makeReferenceImageBase64(asset,timeRatio=.15){
    if(!asset?.url)return null;
    if(asset.type==="video"){
      const video=document.createElement("video");video.crossOrigin="anonymous";video.muted=true;video.playsInline=true;video.src=asset.url;
      await new Promise((resolve,reject)=>{video.onloadeddata=resolve;video.onerror=()=>reject(new Error("No se pudo leer el video de referencia "+(asset.name||"del proyecto")));});
      try{const ratio=Math.max(.05,Math.min(.95,Number(timeRatio)||.15));video.currentTime=Math.min(Math.max(0,(video.duration||1)-.08),Math.max(0,(video.duration||1)*ratio));await new Promise(resolve=>{video.onseeked=resolve;setTimeout(resolve,1500);});}catch(_){}
      const canvas=document.createElement("canvas");canvas.width=480;canvas.height=480;
      const ctx=canvas.getContext("2d");const scale=Math.min(480/video.videoWidth,480/video.videoHeight);
      const width=video.videoWidth*scale,height=video.videoHeight*scale;
      ctx.fillStyle="#111827";ctx.fillRect(0,0,480,480);ctx.drawImage(video,(480-width)/2,(480-height)/2,width,height);
      video.pause();video.removeAttribute("src");video.load();
      return canvas.toDataURL("image/jpeg",.84).split(",")[1];
    }
    const image=new Image();image.crossOrigin="anonymous";image.src=asset.url;
    await new Promise((resolve,reject)=>{image.onload=resolve;image.onerror=()=>reject(new Error("No se pudo leer la imagen de referencia "+(asset.name||"del proyecto")));});
    const canvas=document.createElement("canvas");canvas.width=480;canvas.height=480;
    const ctx=canvas.getContext("2d");const scale=Math.min(480/image.naturalWidth,480/image.naturalHeight);
    const width=image.naturalWidth*scale,height=image.naturalHeight*scale;
    ctx.fillStyle="#111827";ctx.fillRect(0,0,480,480);ctx.drawImage(image,(480-width)/2,(480-height)/2,width,height);
    return canvas.toDataURL("image/jpeg",.84).split(",")[1];
  }
  async function generateSegmentImages(manifest,button,status){
    if(!manifest.projectId)throw new Error("La producción no está vinculada a un proyecto.");
    if(typeof window.VSASupabaseClient!=="function"||typeof window.VSAGetSessionToken!=="function")
      throw new Error("Inicia sesión para generar y guardar imágenes.");
    const sb=window.VSASupabaseClient();
    const {data:{user},error:userError}=await sb.auth.getUser();
    if(userError)throw userError;
    if(!user)throw new Error("Tu sesión expiró. Inicia sesión nuevamente.");
    const token=await window.VSAGetSessionToken();
    const pending=manifest.segments.filter(segment=>!segment.assets?.image);
    if(!pending.length){status.textContent="Todos los segmentos ya tienen una imagen asignada.";return;}
    let completed=0;
    button.disabled=true;
    try{
      for(const segment of pending){
        status.textContent="Generando fotograma "+(completed+1)+" de "+pending.length+" · "+segment.id+". Se aplican referencias del proyecto y ficha de personajes.";
        const byId=new Map(availableAssets.map(asset=>[String(asset.id),asset]));
        const assigned=[
          ...(segment.references?.characters||[]),
          ...(segment.references?.environment?[segment.references.environment]:[]),
          ...(segment.references?.props||[])
        ].map(ref=>({...byId.get(String(ref.id)),...ref,type:byId.get(String(ref.id))?.type||"image"}));
        const previousSegment=manifest.segments.find(item=>item.id===segment.references?.previousSegmentId);
        const previousMaster=segment.continuity?.sameSceneAsPrevious&&previousSegment?.assets?.image
          ? [{...byId.get(String(previousSegment.assets.image.id)),...previousSegment.assets.image,type:"image"}] : [];
        const projectRefs=availableAssets.filter(asset=>asset.projectId===manifest.projectId
          && !/^segment-seg-\d{4}-/i.test(asset.name||""));
        const referenceAssets=[...new Map([...assigned,...previousMaster,...projectRefs].filter(asset=>asset?.url).map(asset=>[String(asset.id),asset])).values()].slice(0,4);
        const referenceImages=[],referenceAssetIds=[];
        for(const asset of referenceAssets){
          try{const encoded=await makeReferenceImageBase64(asset,manifest.targetSeconds?segment.startSeconds/manifest.targetSeconds:.15);if(encoded){referenceImages.push(encoded);referenceAssetIds.push(String(asset.id));}}
          catch(referenceError){console.warn("Referencia omitida:",asset.name,referenceError.message);}
        }
        const response=await fetch("/api/jobs",{
          method:"POST",
          headers:{"content-type":"application/json","authorization":"Bearer "+token},
          body:JSON.stringify({
            action:"generate_image",projectId:manifest.projectId,referenceImages,referenceAssetIds,
            prompt:[
              segment.visualPrompt||"",
              "BIBLIA VISUAL OBLIGATORIA DE PERSONAJES:",
              ...(manifest.characters||[]).map(character=>character.name+": "+String(character.description||"Mantener rasgos visibles en las imágenes de referencia.").slice(0,180)),
              "REFERENCIAS MULTIMODALES: utiliza las imágenes adjuntas como referencia real de identidad, vestuario, escenario y objetos. Mantén sus rasgos reconocibles.",
              "ÍNDICE DE REFERENCIAS: "+referenceAssets.map((asset,index)=>"Imagen "+index+" = "+(asset.name||"referencia del proyecto")).join("; "),
              "Si hay una imagen del segmento anterior, conserva los mismos rostros, proporciones, ropa, iluminación y distribución espacial. Cambia únicamente la acción y el encuadre indicados.",
              "Una sola imagen cinematográfica horizontal 16:9. No combinar escenas, no cambiar rostros, peinados, vestuario, proporciones ni objetos."
            ].filter(Boolean).join("\\n").slice(0,3000)
          })
        });
        const result=await response.json().catch(()=>({}));
        if(!response.ok||!result.ok)
          throw new Error(result.message||"Se detuvo la generación de fotogramas en "+segment.id+".");
        const binary=atob(result.image);
        const bytes=new Uint8Array(binary.length);
        for(let i=0;i<binary.length;i++)bytes[i]=binary.charCodeAt(i);
        const blob=new Blob([bytes],{type:"image/png"});
        const fileName="segment-"+segment.id+"-"+Date.now()+".png";
        const storagePath=user.id+"/"+manifest.projectId+"/"+fileName;
        const {error:uploadError}=await sb.storage.from("video-assets").upload(storagePath,blob,{contentType:"image/png",upsert:false});
        if(uploadError)throw uploadError;
        const {data:record,error:recordError}=await sb.from("project_assets").insert({
          project_id:manifest.projectId,user_id:user.id,storage_path:storagePath,
          file_name:fileName,mime_type:"image/png",asset_type:"image"
        }).select("id").single();
        if(recordError){
          await sb.storage.from("video-assets").remove([storagePath]);
          throw recordError;
        }
        const {data:signed}=await sb.storage.from("video-assets").createSignedUrl(storagePath,3600);
        window.VSAProductionEngine.assignAsset(manifest,segment.id,"image",{
          id:record.id,url:signed?.signedUrl||null,storagePath,name:fileName,type:"image"
        });
        if(segment.status==="planned")window.VSAProductionEngine.transition(manifest,segment.id,"assets_ready");
        try{
          await window.VSAProductionEngine.saveManifest(manifest);
        }catch(saveError){
          await sb.from("project_assets").delete().eq("id",record.id);
          await sb.storage.from("video-assets").remove([storagePath]);
          throw saveError;
        }
        availableAssets.push({id:record.id,projectId:manifest.projectId,url:signed?.signedUrl||null,storagePath,name:fileName,type:"image",mime:"image/png"});
        completed++;
      }
      status.textContent="Fotogramas guardados: "+completed+". Se conservaron en Supabase y quedaron asignados a sus segmentos.";
      window.VSAAvailableAssets=availableAssets;
      window.dispatchEvent(new CustomEvent("vsa-assets-loaded",{detail:{assets:availableAssets}}));
    }catch(error){
      status.textContent="Proceso detenido. Fotogramas guardados en esta sesión: "+completed+" de "+pending.length+". "+error.message+" Puedes continuar después sin repetir los ya guardados.";
      throw error;
    }finally{
      button.disabled=false;
    }
  }
  function hydrateAssetUrls(manifest){
    const byId=new Map(availableAssets.map(asset=>[String(asset.id),asset]));
    manifest.segments.forEach(segment=>{
      [segment.assets?.image,segment.assets?.video,segment.references?.environment,...(segment.references?.characters||[]),...(segment.references?.props||[]),...(segment.assets?.audio||[])].filter(Boolean).forEach(ref=>{
        const fresh=byId.get(String(ref.id));if(fresh?.url)ref.url=fresh.url;
      });
    });
    return manifest;
  }
  function render(manifest){
    hydrateAssetUrls(manifest);
    panel.replaceChildren();
    addText(panel,"p","Producción: "+manifest.title+" · "+manifest.totalSegments+" segmentos · "+formatTime(manifest.targetSeconds)+" · Guardado en Supabase.");
    addText(panel,"p","El manifiesto se guarda en la nube. La producción utiliza exclusivamente las imágenes maestras del proyecto como fondos y fuentes visuales; el motor compone animación 2D por capas, sin clips de video ni motores neuronales.","hint");
    const cast=document.createElement("section");cast.className="cast-manager";
    addText(cast,"h4","Personajes de esta historia");
    const addRow=document.createElement("div");addRow.className="cast-add-row";
    const nameInput=document.createElement("input");nameInput.type="text";nameInput.maxLength=80;nameInput.placeholder="Nombre de un personaje nuevo";
    const profileInput=document.createElement("textarea");profileInput.rows=2;profileInput.maxLength=1200;profileInput.placeholder="Rasgos físicos, edad aparente, cabello, complexión, vestuario y accesorios permanentes";
    const addButton=document.createElement("button");addButton.type="button";addButton.className="secondary";addButton.textContent="Agregar personaje";
    addButton.addEventListener("click",async()=>{
      try{window.VSAProductionEngine.addCharacter(manifest,nameInput.value,profileInput.value);await window.VSAProductionEngine.saveManifest(manifest);render(manifest);}
      catch(error){castMessage.textContent=error.message;}
    });
    addRow.append(nameInput,profileInput,addButton);cast.append(addRow);
    const castMessage=addText(cast,"p","","hint");
    const voiceGrid=document.createElement("div");voiceGrid.className="character-voice-grid";
    manifest.characters.forEach(character=>{
      const wrap=document.createElement("label");wrap.textContent=character.name;
      const profile=document.createElement("textarea");profile.rows=3;profile.maxLength=1200;profile.placeholder="Descripción visual permanente del personaje";profile.value=character.description||"";
      profile.addEventListener("change",async()=>{try{window.VSAProductionEngine.updateCharacterProfile(manifest,character.name,profile.value);await window.VSAProductionEngine.saveManifest(manifest);castMessage.textContent="Apariencia y vestuario guardados para "+character.name+"."; }catch(error){castMessage.textContent=error.message;}});
      const select=document.createElement("select");select.className="character-voice-select";
      const placeholder=document.createElement("option");placeholder.value="";placeholder.textContent="Voz asignada automáticamente · cambiar opcionalmente";select.append(placeholder);
      const approvedIds=window.VSAProductionEngine.VOICES;
      (window.VSASpeechifyVoices||[]).filter(voice=>approvedIds.includes(voice.id)).forEach(voice=>{const option=document.createElement("option");option.value=voice.id;option.textContent=voice.display_name+" · "+voice.gender+" · "+voice.locale;select.append(option);});
      if(approvedIds.includes(character.voice))select.value=character.voice;else select.value="";
      select.addEventListener("change",async()=>{try{if(!select.value)return;window.VSAProductionEngine.assignVoice(manifest,character.name,select.value);await window.VSAProductionEngine.saveManifest(manifest);castMessage.textContent="Voz aprobada guardada para "+character.name+"."; }catch(error){castMessage.textContent=error.message;}});
      wrap.append(profile,select);voiceGrid.append(wrap);
    });
    cast.append(voiceGrid);panel.append(cast);
    const validation=window.VSAProductionEngine.validateManifest(manifest);
    addText(panel,"p",validation.valid?"Línea de tiempo validada: "+validation.segments+" segmentos, sin huecos ni solapamientos.":"Revisión pendiente: "+validation.errors.slice(0,2).join(" "),"hint");
    const generationRow=document.createElement("div");
    generationRow.className="segment-generation-controls";
    const generateImagesButton=document.createElement("button");
    generateImagesButton.type="button";
    generateImagesButton.id="production-generate-images-btn";
    generateImagesButton.className="primary";
    generateImagesButton.textContent="Generar fotogramas de segmentos pendientes";
    const generationStatus=addText(generationRow,"p","Genera y guarda en Supabase los fotogramas maestros que falten. Esas mismas imágenes se utilizan directamente en la producción 2D; las capas animables se derivan de ellas sin sustituirlas.","hint");
    generationStatus.id="production-generation-status";
    generateImagesButton.addEventListener("click",async()=>{
      try{await generateSegmentImages(manifest,generateImagesButton,generationStatus);render(manifest);}
      catch(error){generationStatus.textContent=error.message;}
    });
    generationRow.append(generateImagesButton);
    panel.append(generationRow);
    const exportRow=document.createElement("div");exportRow.className="segment-generation-controls";
    const exportButton=document.createElement("button");exportButton.type="button";exportButton.className="secondary";exportButton.textContent="Producir película animada 2D";
    const hasApprovedDialogue=manifest.segments.some(segment=>(segment.dialogues||[]).length>0);
    const exportStatus=addText(exportRow, "p", hasApprovedDialogue
      ? "La película 2D utilizará las imágenes maestras guardadas en este proyecto, reutilizará los audios Speechify y generará automáticamente los fotogramas faltantes."
      : "La película 2D utilizará las imágenes maestras guardadas en este proyecto. Se generarán automáticamente los fotogramas faltantes; las capas derivadas podrán animarse sin sustituir las imágenes originales.", "hint");
    exportButton.addEventListener("click",async()=>{
      exportButton.disabled=true;
      try{
        const workerReady=await window.VSACpuRenderer?.checkAvailability?.(exportStatus);
        if(!workerReady)throw new Error(exportStatus.textContent||"El trabajador CPU remoto no está disponible. No se generarán imágenes.");
        if(manifest.audioVersion!==window.VSASceneEngine.audioVersion
            ||!manifest.segments.every(segment=>Array.isArray(segment.audioSources)&&segment.audioSources.length
              &&segment.audioSources.every(source=>Array.isArray(source.cues)))){
          const story=manifest.storyText||$("video-story")?.value.trim()||"";
          if(!story)throw new Error("No se encontró el guion original para actualizar el diseño sonoro. Vuelve a abrir o preparar la producción desde su historia.");
          const semanticPlan=manifest.semanticPlan||await window.VSASemanticInterpreter.analyze(story);
          manifest.semanticPlan=semanticPlan;
          const refreshed=window.VSASceneEngine.buildProductionPlan(
            semanticPlan,manifest.targetSeconds,manifest.maxSegmentSeconds
          );
          if(refreshed.segments.length!==manifest.segments.length)
            throw new Error("El plan sonoro actualizado no coincide con los segmentos guardados. No se modificaron tus imágenes ni las voces aprobadas.");
          manifest.segments.forEach((segment,index)=>{
            const fresh=refreshed.segments[index];
            segment.audioPrompt=fresh.audioPrompt;
            segment.audioSources=fresh.audioSources;
            segment.audioCues=fresh.audioCues;
          });
          manifest.audioVersion=window.VSASceneEngine.audioVersion;
          await window.VSAProductionEngine.saveManifest(manifest);
          window.VSAActiveManifest=manifest;
        }
        const requestedCues=manifest.segments.flatMap(segment=>
          (Array.isArray(segment.audioSources)?segment.audioSources:[]).flatMap(source=>Array.isArray(source.cues)?source.cues:[])
        );
        await window.VSANaturalAudio.verifyAssets(requestedCues);
        validateApprovedDialogueAssignments(manifest);
        const missingFrames=manifest.segments.filter(segment=>!segment.assets?.image?.storagePath);
        if(missingFrames.length){
          exportStatus.textContent="Generando automáticamente "+missingFrames.length+" fotogramas maestros para el montaje 2D…";
          await generateSegmentImages(manifest,exportButton,exportStatus);
        }
        const stillMissing=manifest.segments.filter(segment=>!segment.assets?.image?.url);
        if(stillMissing.length)throw new Error("No se pudieron generar los fotogramas de "+stillMissing.map(segment=>segment.id).join(", ")+". La exportación se detuvo para no entregar segmentos vacíos.");
        await window.VSACpuRenderer.renderFilm(manifest,exportStatus);
      }
      catch(error){exportStatus.textContent="No se pudo montar la película: "+error.message;}
      finally{exportButton.disabled=false;}
    });
    exportRow.append(exportButton);panel.append(exportRow);
    const list=document.createElement("div");list.className="segment-list";
    manifest.segments.forEach(segment=>{
      const card=document.createElement("article");card.className="segment-card";
      addText(card,"strong",segment.id+" · "+formatTime(segment.startSeconds)+"–"+formatTime(segment.endSeconds)+" · "+segment.durationSeconds+" s");
      addText(card,"p","Escena "+segment.sceneNumber+" / Toma "+segment.shotNumber+" · "+segment.shotTitle);
      const soundDirections=[...new Set(String(segment.audioPrompt||"").match(/\([^()]*\)/g)||[])];
      const soundLabel=soundDirections.length?soundDirections.join(" "):"(Sin música ni efectos añadidos; conservar únicamente los diálogos aprobados).";
      addText(card,"small","Diseño sonoro: "+soundLabel,"hint");
      addText(card,"small","Estado: "+segment.status+" · "+(segment.dialogues.length?segment.dialogues.length+" diálogo(s)":"Sin diálogo detectado"));
      if(segment.dialogues.length)addText(card,"p",segment.dialogues.map(line=>line.character+": "+line.text).join(" | "));
      const projectAssets=availableAssets.filter(asset=>!manifest.projectId||asset.projectId===manifest.projectId);
      const references=document.createElement("div");references.className="segment-references";
      const makeAssetSelect=(label,role,character)=>{
        const wrap=document.createElement("label");wrap.textContent=label;
        const select=document.createElement("select");
        const empty=document.createElement("option");empty.value="";empty.textContent="Selecciona un recurso de la biblioteca";select.append(empty);
        projectAssets.filter(asset=>asset.type===(role==="video"?"video":"image")).forEach(asset=>{const option=document.createElement("option");option.value=asset.id;option.textContent=asset.name;select.append(option);});
        const existing=role==="image"?segment.assets.image:role==="video"?segment.assets.video:role==="environment"?segment.references.environment:role==="prop"?segment.references.props[0]:segment.references.characters.find(item=>item.character===character);
        if(existing)select.value=existing.id;
        select.addEventListener("change",async()=>{try{if(!select.value)return;const asset=projectAssets.find(item=>item.id===select.value);window.VSAProductionEngine.assignAsset(manifest,segment.id,role,{...asset,character});if(role==="image"&&segment.status==="planned")window.VSAProductionEngine.transition(manifest,segment.id,"assets_ready");window.VSAProductionEngine.resolveContinuity(manifest);await window.VSAProductionEngine.saveManifest(manifest);render(manifest);}catch(error){castMessage.textContent=error.message;}});
        wrap.append(select);references.append(wrap);
      };
      makeAssetSelect("Imagen de fondo de esta toma","image");
      makeAssetSelect("Escenario / locación","environment");
      manifest.characters.forEach(character=>makeAssetSelect("Capa PNG transparente de "+character.name,"character",character.name));
      makeAssetSelect("Capa PNG transparente de vehículo / objeto","prop");
      if(!projectAssets.length)addText(references,"small","No hay recursos disponibles en la biblioteca de este proyecto.","hint");
      addText(references,"small","Para animar personajes u objetos sobre un fondo, asigna PNG con transparencia. El compositor aplica desplazamiento y movimiento 2D a esas capas.","hint");
      card.append(references);
      const details=document.createElement("details"),summary=document.createElement("summary");summary.textContent="Ver prompt visual y continuidad";details.append(summary);
      const prompt=document.createElement("textarea");prompt.readOnly=true;prompt.rows=4;prompt.value=segment.visualPrompt;details.append(prompt);
      addText(details,"small",segment.continuity.sameSceneAsPrevious?"Hereda referencias de la toma anterior de esta escena.":"Inicio de escena: define sus referencias visuales.");
      card.append(details);list.append(card);
    });
    panel.append(list);
  }
  async function restoreLatestManifest(projectId){
    if(!projectId||typeof window.VSASupabaseClient!=="function")return;
    try{
      if(typeof window.VSALoadSpeechifyVoices==="function")await window.VSALoadSpeechifyVoices();
      window.VSAProductionEngine.setVoices(window.VSAApprovedSpeechifyVoices||[]);
      const {data,error}=await window.VSASupabaseClient()
        .from("production_manifests")
        .select("manifest")
        .eq("project_id",projectId)
        .order("updated_at",{ascending:false})
        .limit(1)
        .maybeSingle();
      if(error)throw error;
      if(data?.manifest){
        window.VSAActiveManifest=hydrateAssetUrls(data.manifest);
        render(data.manifest);
      }else{
        window.VSAActiveManifest=null;
        panel.replaceChildren();
        addText(panel,"p","Este proyecto todavía no tiene una producción guardada en la nube.","hint");
      }
    }catch(error){
      addText(panel,"p","No se pudo recuperar la producción guardada: "+error.message,"hint");
    }
  }
  const projectSelect=$("generation-project");
  if(projectSelect)projectSelect.addEventListener("change",()=>restoreLatestManifest(projectSelect.value));
  async function prepareManifest(durationSeconds,modeLabel){
    try{
      if(typeof window.VSALoadSpeechifyVoices==="function")await window.VSALoadSpeechifyVoices();
      window.VSAProductionEngine.setVoices(window.VSAApprovedSpeechifyVoices||[]);
      const story=$("video-story")?.value.trim()||"";
      if(!story)throw new Error("Primero escribe la historia.");
      const project=$("generation-project");
      if(!project?.value)throw new Error("Selecciona primero el proyecto destino.");
      const analysis=await window.VSASemanticInterpreter.analyze(story);
      const projectName=project.selectedOptions?.[0]?.textContent||"Producción";
      const segmentSeconds=Number(segmentDurationSelect?.value)===30?30:15;
      const manifest=window.VSAProductionEngine.createManifest(analysis,{
        durationSeconds,maxSegmentSeconds:segmentSeconds,projectId:project.value,
        title:projectName+" · "+modeLabel
      });
      manifest.storyText=story;
      manifest.semanticPlan=analysis;
      if(!manifest.totalSegments)throw new Error("No se detectaron escenas para construir segmentos.");
      window.VSAProductionEngine.resolveContinuity(manifest);
      await window.VSAProductionEngine.saveManifest(manifest);
      window.VSAActiveManifest=manifest;
      render(manifest);
    }catch(error){panel.textContent="No se pudo preparar el manifiesto: "+error.message;}
  }
  function validateApprovedDialogueAssignments(manifest){
    const approved=new Set(window.VSAProductionEngine?.VOICES||window.VSAApprovedSpeechifyVoices||[]);
    const characters=new Map((manifest.characters||[]).map(character=>[String(character.name||"").toLowerCase(),character]));
    const cached=new Set((manifest.speechifyAudio||[]).filter(item=>item?.storagePath).map(item=>item.key));
    const missing=[];
    for(const segment of manifest.segments||[]){
      (segment.dialogues||[]).forEach((line,index)=>{
        const key=segment.id+":"+index;
        if(cached.has(key))return;
        const character=characters.get(String(line.character||"").toLowerCase());
        const voice=String(line.voice||character?.voice||"").trim();
        if(!voice||!approved.has(voice))missing.push(line.character||"personaje sin nombre");
      });
    }
    if(missing.length)throw new Error("Antes de generar imágenes, asigna una voz Speechify aprobada a: "+[...new Set(missing)].join(", ")+". Los diálogos no se reescribirán ni sustituirán.");
  }

  // Single production entry point: every duration is rendered by the remote CPU 2D compositor.
  // It uses the exact master images saved in this project and never submits a neural/GPU job.
  window.VSAProduce2DFilm=async function(){
    if(typeof window.VSALoadSpeechifyVoices==="function")await window.VSALoadSpeechifyVoices();
    window.VSAProductionEngine.setVoices(window.VSAApprovedSpeechifyVoices||[]);
    const story=$("video-story")?.value.trim()||"";
    const project=$("generation-project");
    const duration=Number(videoDurationSelect?.value)||0;
    const segmentSeconds=Number(segmentDurationSelect?.value)===30?30:15;
    if(story.length<30)throw new Error("Escribe una historia de al menos 30 caracteres.");
    if(!project?.value)throw new Error("Selecciona primero un proyecto destino.");
    if(!Number.isInteger(duration)||duration<15||duration>1200||duration%segmentSeconds!==0)
      throw new Error("Selecciona una duración de 15 segundos a 20 minutos, divisible entre segmentos de "+segmentSeconds+" segundos.");

    const outputStatus=$("video-message")||$("production-generation-status");
    if(!window.VSACpuRenderer?.checkAvailability)
      throw new Error("El comprobador del trabajador CPU remoto no está cargado. No se consumirán cuotas de imágenes.");
    const workerReady=await window.VSACpuRenderer.checkAvailability(outputStatus);
    if(!workerReady)throw new Error(outputStatus?.textContent||"El trabajador CPU remoto no está disponible. No se consumirán cuotas de imágenes.");

    let manifest=window.VSAActiveManifest;
    const compatible=manifest
      &&manifest.projectId===project.value
      &&Number(manifest.targetSeconds)===duration
      &&Number(manifest.maxSegmentSeconds)===segmentSeconds
      &&manifest.storyText===story
      &&Array.isArray(manifest.segments);
    if(!compatible){
      const analysis=await window.VSASemanticInterpreter.analyze(story);
      const projectName=project.selectedOptions?.[0]?.textContent||"Producción";
      manifest=window.VSAProductionEngine.createManifest(analysis,{
        durationSeconds:duration,maxSegmentSeconds:segmentSeconds,projectId:project.value,
        title:projectName+" · Película automática"
      });
      manifest.storyText=story;
      manifest.semanticPlan=analysis;
      if(!manifest.totalSegments)throw new Error("No se detectaron escenas para construir segmentos.");
      window.VSAProductionEngine.resolveContinuity(manifest);
      await window.VSAProductionEngine.saveManifest(manifest);
      window.VSAActiveManifest=manifest;
      render(manifest);
    }else{
      hydrateAssetUrls(manifest);
      if(!manifest.semanticPlan){
        manifest.semanticPlan=await window.VSASemanticInterpreter.analyze(story);
        await window.VSAProductionEngine.saveManifest(manifest);
        window.VSAActiveManifest=manifest;
      }
    }

    // Upgrade only the sound-design fields of older saved manifests. Preserve
    // approved voice assignments, master images, references and existing assets.
    const audioPlanValid=segment=>{
      const sources=Array.isArray(segment.audioSources)?segment.audioSources:[];
      if(!sources.length)return false;
      let cursor=0;
      for(const source of sources){
        const offset=Number(source?.offsetSeconds),span=Number(source?.durationSeconds);
        if(!Number.isFinite(offset)||!Number.isFinite(span)||span<=0||Math.abs(offset-cursor)>0.02
            ||typeof source?.text!=="string")return false;
        cursor+=span;
      }
      return Math.abs(cursor-Number(segment.durationSeconds))<=0.02;
    };
    if(manifest.audioVersion!==window.VSASceneEngine.audioVersion||!manifest.segments.every(segment=>
      audioPlanValid(segment)&&segment.audioSources.every(source=>Array.isArray(source.cues)))){
      const refreshedPlan=window.VSASceneEngine.buildProductionPlan(
        (manifest.semanticPlan||await window.VSASemanticInterpreter.analyze(story)),duration,segmentSeconds
      );
      if(refreshedPlan.segments.length!==manifest.segments.length)
        throw new Error("No se pudo actualizar el diseño sonoro sin alterar la estructura de segmentos. Revisa el plan antes de continuar.");
      manifest.segments.forEach((segment,index)=>{
        const fresh=refreshedPlan.segments[index];
        segment.audioPrompt=fresh.audioPrompt;
        segment.audioSources=fresh.audioSources;
        segment.audioCues=fresh.audioCues;
      });
      manifest.semanticPlan=manifest.semanticPlan||await window.VSASemanticInterpreter.analyze(story);
      manifest.audioVersion=window.VSASceneEngine.audioVersion;
      await window.VSAProductionEngine.saveManifest(manifest);
      window.VSAActiveManifest=manifest;
      render(manifest);
    }

    const requestedCues=manifest.segments.flatMap(segment=>
      (Array.isArray(segment.audioSources)?segment.audioSources:[]).flatMap(source=>Array.isArray(source.cues)?source.cues:[])
    );
    await window.VSANaturalAudio.verifyAssets(requestedCues);
    validateApprovedDialogueAssignments(manifest);

    const generateButton=$("production-generate-images-btn");
    const status=$("production-generation-status");
    if(!generateButton||!status)throw new Error("No se pudo preparar el panel de imágenes maestras. Actualiza la página e inténtalo de nuevo.");
    const missing=manifest.segments.filter(segment=>!segment.assets?.image?.storagePath);
    if(missing.length){
      status.textContent="Preparando automáticamente "+missing.length+" fotogramas maestros. Los límites gratuitos diarios se respetan; si se agota el cupo, podrás reanudar sin repetir los ya guardados.";
      await generateSegmentImages(manifest,generateButton,status);
      render(manifest);
    }
    const stillMissing=manifest.segments.filter(segment=>!segment.assets?.image?.storagePath);
    if(stillMissing.length)throw new Error("Todavía faltan "+stillMissing.length+" imágenes maestras. La producción se detuvo sin sustituirlas ni enviar trabajos externos.");
    outputStatus.textContent="Todas las imágenes maestras originales están listas. Enviando la producción 2D al trabajador CPU remoto…";
    await window.VSACpuRenderer.renderFilm(manifest,outputStatus);
  };

  function syncFilmDurations(){
    if(!segmentDurationSelect||!filmDurationSelect)return;
    const segment=Number(segmentDurationSelect.value)||15;
    [...filmDurationSelect.options].forEach(option=>{option.disabled=Number(option.value)%segment!==0;});
    if(filmDurationSelect.selectedOptions[0]?.disabled){
      const firstAvailable=[...filmDurationSelect.options].find(option=>!option.disabled);
      if(firstAvailable)filmDurationSelect.value=firstAvailable.value;
    }
    if(videoDurationSelect)videoDurationSelect.value=filmDurationSelect.value;
  }
  function syncVideoFromFilm(){
    if(!filmDurationSelect||!videoDurationSelect)return;
    const duration=Number(videoDurationSelect.value);
    if(duration===15&&Number(segmentDurationSelect?.value)===30)segmentDurationSelect.value="15";
    filmDurationSelect.value=String(duration);
    syncFilmDurations();
  }
  function syncFilmFromVideo(){
    if(!filmDurationSelect||!videoDurationSelect)return;
    const duration=Number(filmDurationSelect.value);
    if(duration===15&&Number(segmentDurationSelect?.value)===30)segmentDurationSelect.value="15";
    videoDurationSelect.value=String(duration);
    syncFilmDurations();
  }
  segmentDurationSelect?.addEventListener("change",syncFilmDurations);
  filmDurationSelect?.addEventListener("change",syncFilmFromVideo);
  videoDurationSelect?.addEventListener("change",syncVideoFromFilm);
  syncFilmDurations();
  shortButton.addEventListener("click",()=>{
    const duration=Number(filmDurationSelect?.value)||1200;
    prepareManifest(duration,"Película · "+formatTime(duration)+" · segmentos de "+(Number(segmentDurationSelect?.value)||15)+" segundos");
  });
  window.addEventListener("vsa-assets-loaded",event=>{availableAssets=Array.isArray(event.detail?.assets)?event.detail.assets:[];if(window.VSAActiveManifest)render(window.VSAActiveManifest);});
  window.addEventListener("vsa-production-updated",event=>{if(event.detail?.manifest)window.VSAActiveManifest=hydrateAssetUrls(event.detail.manifest);});
  window.VSARenderActiveProduction=()=>{if(window.VSAActiveManifest)render(window.VSAActiveManifest);};
})();