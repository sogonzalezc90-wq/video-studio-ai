(() => {
  "use strict";
  const $=id=>document.getElementById(id);
  function cueMusicPluck(ctx,dest,when,frequency,duration,volume=.025){
    const osc=ctx.createOscillator(),filter=ctx.createBiquadFilter(),gain=ctx.createGain();
    osc.type="triangle";osc.frequency.setValueAtTime(frequency,when);
    filter.type="lowpass";filter.frequency.value=2400;filter.Q.value=.55;
    gain.gain.setValueAtTime(.0001,when);gain.gain.exponentialRampToValueAtTime(volume,when+.018);
    gain.gain.exponentialRampToValueAtTime(.0001,when+duration);
    osc.connect(filter);filter.connect(gain);gain.connect(dest);osc.start(when);osc.stop(when+duration+.02);
  }
  function scheduleOriginalMusic(ctx,dest,when,duration,directive){
    const mood=/suspenso|suspense|misterio|tensión|tension/i.test(directive)?"minor-dark":
      /acción|accion|persecución|persecucion|adrenalina/i.test(directive)?"minor-drive":
      /romántica|romantica|romance|amor/i.test(directive)?"major-warm":"major-neutral";
    const roots=mood==="minor-dark"?[110,98,103.83,98]:
      mood==="minor-drive"?[110,130.81,146.83,123.47]:
      mood==="major-warm"?[130.81,174.61,196,164.81]:[146.83,130.81,174.61,196];
    const third=mood==="major-warm"||mood==="major-neutral"?1.25992:1.18921;
    const bar=2.4;
    for(let offset=0,index=0;offset<duration;offset+=bar,index++){
      const span=Math.min(bar,duration-offset),root=roots[index%roots.length],at=when+offset;
      const chord=[root,root*third,root*1.4983];
      chord.forEach((frequency,n)=>{
        const osc=ctx.createOscillator(),filter=ctx.createBiquadFilter(),gain=ctx.createGain();
        osc.type=n===1?"triangle":"sine";osc.frequency.setValueAtTime(frequency,at);
        filter.type="lowpass";filter.frequency.setValueAtTime(n===0?620:1180,at);filter.Q.value=.45;
        const peak=n===0?.022:.014;
        const attack=Math.min(.55,span*.22),release=Math.min(.42,span*.25);
        const sustainEnd=Math.max(attack,span-release);
        gain.gain.setValueAtTime(.0001,at);
        gain.gain.linearRampToValueAtTime(peak,at+attack);
        gain.gain.setValueAtTime(peak,at+sustainEnd);
        gain.gain.linearRampToValueAtTime(.0001,at+span);
        osc.connect(filter);filter.connect(gain);gain.connect(dest);
        osc.start(at);osc.stop(at+span+.02);
      });
      if(span>.08){
        const bass=ctx.createOscillator(),bassFilter=ctx.createBiquadFilter(),bassGain=ctx.createGain();
        bass.type="triangle";bass.frequency.setValueAtTime(root/2,at);
        bassFilter.type="lowpass";bassFilter.frequency.value=180;
        bassGain.gain.setValueAtTime(.0001,at);
        bassGain.gain.linearRampToValueAtTime(.025,at+Math.min(.07,span*.2));
        bassGain.gain.exponentialRampToValueAtTime(.0001,at+Math.min(1.1,span));
        bass.connect(bassFilter);bassFilter.connect(bassGain);bassGain.connect(dest);
        bass.start(at);bass.stop(at+Math.min(1.15,span)+.02);
      }
      const melody=[chord[0]*2,chord[1]*2,chord[2]*2,chord[1]*2];
      for(let step=0;step<4;step++){
        const noteAt=at+.18+step*.48;
        if(noteAt+.22<at+span)cueMusicPluck(ctx,dest,noteAt,melody[(step+index)%melody.length],.22,.012);
      }
    }
  }
  async function prepareApprovedDialogue(manifest,segments,audioCtx,status){
    const lines=segments.flatMap(segment=>(segment.dialogues||[]).map((line,index)=>({segment,line,index})));
    const buffers=new Map();
    if(!lines.length)return buffers;
    if(typeof window.VSASupabaseClient!=="function"||typeof window.VSAGetSessionToken!=="function")
      throw new Error("Inicia sesión para reutilizar y guardar los diálogos Speechify aprobados.");
    const sb=window.VSASupabaseClient();
    const {data:{user},error:userError}=await sb.auth.getUser();
    if(userError)throw userError;
    if(!user)throw new Error("Tu sesión expiró. Inicia sesión nuevamente.");
    const approved=new Set(window.VSAProductionEngine?.VOICES||window.VSAApprovedSpeechifyVoices||[]);
    const characters=new Map((manifest.characters||[]).map(character=>[String(character.name||"").toLowerCase(),character]));
    const cached=Array.isArray(manifest.speechifyAudio)?manifest.speechifyAudio:[];
    const missing=[];
    for(const item of lines){
      const key=item.segment.id+":"+item.index;
      const stored=cached.find(entry=>entry.key===key&&entry.storagePath);
      if(stored){
        const {data,error}=await sb.storage.from("video-assets").createSignedUrl(stored.storagePath,3600);
        if(error||!data?.signedUrl)throw new Error("No se pudo recuperar el diálogo Speechify guardado para "+item.line.character+".");
        const response=await fetch(data.signedUrl);
        if(!response.ok)throw new Error("No se pudo descargar el diálogo Speechify de "+item.line.character+".");
        buffers.set(key,await audioCtx.decodeAudioData(await response.arrayBuffer()));
        continue;
      }
      const character=characters.get(String(item.line.character||"").toLowerCase());
      const voice=String(item.line.voice||character?.voice||"").trim();
      if(!voice||!approved.has(voice))
        throw new Error("Falta una voz Speechify aprobada para "+(item.line.character||"un personaje")+". Asigna una voz aprobada en el reparto; no se sustituirá automáticamente.");
      missing.push({...item,key,voice});
    }
    if(missing.length){
      const token=await window.VSAGetSessionToken();
      const batchId=crypto.randomUUID();
      const saved=[];
      for(let offset=0;offset<missing.length;offset+=15){
        const batch=missing.slice(offset,offset+15);
        status.textContent="Generando diálogos con las voces Speechify aprobadas · "+Math.min(offset+batch.length,missing.length)+" de "+missing.length+"…";
        const response=await fetch("/api/jobs",{
          method:"POST",
          headers:{"content-type":"application/json",authorization:"Bearer "+token},
          body:JSON.stringify({action:"generate_speech_batch",dialogues:batch.map((item,index)=>({
            index:offset+index,segmentId:item.segment.id,text:item.line.text,voice:item.voice
          }))})
        });
        const result=await response.json().catch(()=>({}));
        if(!response.ok||!result.ok||!Array.isArray(result.audio))
          throw new Error(result.message||"Speechify no pudo generar los diálogos aprobados.");
        const returned=new Map(result.audio.map(item=>[Number(item.index),item]));
        for(let n=0;n<batch.length;n++){
          const item=batch[n],audio=returned.get(offset+n)?.audio;
          if(!audio)throw new Error("Speechify no devolvió el audio de "+item.line.character+".");
          const binary=atob(audio),bytes=new Uint8Array(binary.length);
          for(let j=0;j<binary.length;j++)bytes[j]=binary.charCodeAt(j);
          const storagePath=user.id+"/"+manifest.projectId+"/speechify/"+batchId+"/2d_"+String(offset+n+1).padStart(4,"0")+".mp3";
          const blob=new Blob([bytes],{type:"audio/mpeg"});
          const {error:uploadError}=await sb.storage.from("video-assets").upload(storagePath,blob,{contentType:"audio/mpeg",upsert:false});
          if(uploadError)throw new Error("No se pudo guardar el diálogo aprobado: "+uploadError.message);
          saved.push({key:item.key,storagePath,segmentId:item.segment.id,character:item.line.character});
          buffers.set(item.key,await audioCtx.decodeAudioData(bytes.buffer.slice(0)));
        }
      }
      manifest.speechifyAudio=[...cached.filter(entry=>!saved.some(item=>item.key===entry.key)),...saved];
      await window.VSAProductionEngine.saveManifest(manifest);
    }
    return buffers;
  }
  async function renderFilm(manifest,status,options={}){
    if(!window.VSAProductionEngine||!window.VSAMotionEngine)throw new Error("Los motores de producción no están disponibles.");
    const validation=window.VSAProductionEngine.validateManifest(manifest,{requireImage:true});
    if(!validation.valid)throw new Error("La línea de tiempo no es válida: "+validation.errors.slice(0,4).join(" "));
    const segments=[...manifest.segments].sort((a,b)=>a.order-b.order);
    for(const segment of segments){
      const image=segment.assets?.image;
      if(!image?.url||!image?.id||!image?.storagePath)
        throw new Error(segment.id+": falta una imagen maestra asignada con ID y ruta persistente. No se generará ni sustituirá durante la exportación.");
      if(image.type==="video")throw new Error(segment.id+": el fotograma maestro debe ser una imagen fija guardada en el proyecto.");
    }
    if(typeof OfflineAudioContext==="undefined"||typeof VideoEncoder==="undefined")
      throw new Error("Este navegador no ofrece el renderizador WebCodecs requerido. Actualiza Chrome o Edge; no se activará un renderizador de pago.");
    status.textContent="Preparando voces aprobadas, efectos y mezcla de audio fuera de tiempo real...";
    const sampleRate=24000;
    const audioCtx=new OfflineAudioContext(1,Math.ceil(manifest.targetSeconds*sampleRate),sampleRate);
    const dialogueBuffers=await prepareApprovedDialogue(manifest,segments,audioCtx,status);
    segments.forEach(segment=>{
      segment.visemeTracks=(segment.dialogues||[]).flatMap((line,index)=>{
        const buffer=dialogueBuffers.get(segment.id+":"+index);
        if(!buffer||!window.VSARigEngine?.buildVisemes)return [];
        return [{
          character:line.character,
          startSeconds:Number.isFinite(line.atSeconds)?line.atSeconds:0,
          durationSeconds:buffer.duration,
          visemes:window.VSARigEngine.buildVisemes(line.text,buffer.duration)
        }];
      });
    });
    if(!window.VSANaturalAudio)throw new Error("La biblioteca de ambientes naturales no está disponible. Actualiza la aplicación.");
    const naturalCues=segments.flatMap(segment=>(Array.isArray(segment.audioSources)?segment.audioSources:[])
      .flatMap(source=>Array.isArray(source.cues)?source.cues:[]));
    const unsupported=window.VSANaturalAudio.unsupportedCues?.(naturalCues)||[];
    if(unsupported.length)throw new Error("Faltan grabaciones reales para los efectos: "+unsupported.join(", ")+". No se añadieron pitidos ni ruido sintético.");
    const natural=await window.VSANaturalAudio.load(audioCtx,naturalCues,message=>{status.textContent=message;});
    const master=audioCtx.createGain(),limiter=audioCtx.createDynamicsCompressor();
    limiter.threshold.value=-10;limiter.knee.value=3;limiter.ratio.value=12;limiter.attack.value=.003;limiter.release.value=.18;
    master.gain.value=.88;master.connect(limiter);limiter.connect(audioCtx.destination);
    const dialogueBus=audioCtx.createGain();dialogueBus.gain.value=.94;dialogueBus.connect(master);
    let dialogueSegmentStart=0;
    for(const segment of segments){
      for(let index=0;index<(segment.dialogues||[]).length;index++){
        const line=segment.dialogues[index],buffer=dialogueBuffers.get(segment.id+":"+index);
        if(!buffer)throw new Error(segment.id+": falta el audio Speechify aprobado de "+(line.character||"un personaje")+". No se exportará una película sin su diálogo.");
        const at=Number.isFinite(line.atSeconds)?Math.max(0,line.atSeconds):0;
        const startAt=dialogueSegmentStart+at;
        if(startAt>=manifest.targetSeconds)throw new Error(segment.id+": el diálogo de "+(line.character||"un personaje")+" comienza fuera de la duración del video.");
        if(startAt+buffer.duration>manifest.targetSeconds+.05)
          throw new Error(segment.id+": el diálogo aprobado de "+(line.character||"un personaje")+" rebasa el final del video. Ajusta el tiempo del guion para no cortar palabras.");
        const voiceSource=audioCtx.createBufferSource(),voiceGain=audioCtx.createGain();
        voiceSource.buffer=buffer;
        voiceGain.gain.setValueAtTime(.94,startAt);
        voiceSource.connect(voiceGain);voiceGain.connect(dialogueBus);
        voiceSource.start(startAt);
      }
      dialogueSegmentStart+=Number(segment.durationSeconds)||0;
    }
    const music=audioCtx.createGain();music.gain.value=dialogueBuffers.size?.16:.24;music.connect(master);
    const canvas=document.createElement("canvas");canvas.width=1280;canvas.height=720;
    const ctx=canvas.getContext("2d",{alpha:false});
    if(!ctx)throw new Error("No se pudo crear el lienzo de composición 2D.");
    const prepared=[];
    let elapsed=0;
    for(let i=0;i<segments.length;i++){
      const segment=segments[i],duration=Number(segment.durationSeconds);
      status.textContent="Verificando imagen maestra "+(i+1)+" de "+segments.length+" · "+segment.id;
      const image=await window.VSAMotionEngine.load(segment.assets.image.url);
      if(!image)throw new Error(segment.id+": no se pudo cargar la imagen maestra asignada.");
      const rig=await window.VSAMotionEngine.prepare(segment,image);
      if(!options.allowStaticFixture&&(!Array.isArray(rig?.rigs)||rig.rigs.length===0))
        throw new Error(segment.id+": no se detectó ningún rig animable para esta toma. Se detuvo la exportación para no entregar una imagen fija como si fuera video.");
      const expectedNames=[...new Map([
        ...(Array.isArray(segment.characters)?segment.characters:[]),
        ...(Array.isArray(segment.dialogues)?segment.dialogues.map(line=>line.character):[]),
        ...(Array.isArray(segment.actions)?segment.actions.map(action=>action.actor):[])
      ].map(value=>String(value||"").trim()).filter(Boolean).map(name=>[name.toLowerCase(),name])).values()];
      const speakers=[...new Set((segment.dialogues||[]).map(line=>String(line.character||"").trim().toLowerCase()).filter(Boolean))];
      const facialRigs=(rig?.rigs||[]).filter(item=>item.rig?.face).length;
      if(expectedNames.length&&(!Array.isArray(rig?.rigs)||rig.rigs.length<expectedNames.length)){
        const detected=Array.isArray(rig?.rigs)?rig.rigs.length:0;
        throw new Error(segment.id+": no se pudo articular el elenco completo desde su fotograma maestro ("+detected+" rig(s) detectados para "+expectedNames.length+" entidades). El rig automático actual reconoce cuerpos humanos; animales, frutas, vehículos y objetos requieren rigs especializados. Se detuvo la exportación para no entregar una imagen fija como si tuviera movimiento.");
      }
      if(speakers.length&&facialRigs<speakers.length)
        throw new Error(segment.id+": no se detectaron suficientes rostros para sincronizar los diálogos de "+speakers.length+" personaje(s). No se alteró el audio aprobado y se detuvo la exportación para evitar labios sin sincronía.");
      prepared.push({segment,image,rig,start:elapsed,duration});
      const segmentStart=elapsed;
      (Array.isArray(segment.audioSources)?segment.audioSources:[]).forEach(source=>{
        const offset=Math.max(0,Math.min(duration,Number(source.offsetSeconds)||0));
        const span=Math.max(0,Math.min(duration-offset,Number(source.durationSeconds)||0));
        if(span<=0)return;
        const directives=[...String(source.text||"").matchAll(/\(([^()]{2,500})\)/g)].map(match=>match[1].toLowerCase());
        const musicDirective=directives.find(value=>/(música|musica|banda sonora|score)/i.test(value)&&!/(sin música|sin musica|no music)/i.test(value));
        if(musicDirective)scheduleOriginalMusic(audioCtx,music,segmentStart+offset,span,musicDirective);
      });
      (Array.isArray(segment.audioSources)?segment.audioSources:[]).forEach(source=>{
        const offset=Math.max(0,Math.min(duration,Number(source.offsetSeconds)||0));
        const span=Math.max(0,Math.min(duration-offset,Number(source.durationSeconds)||0));
        if(span<=0)return;
        const cueStart=segmentStart+offset;
        (Array.isArray(source.cues)?source.cues:[]).forEach(cue=>{
          const level=(segment.dialogues||[]).length?.66:.88;
          natural.play(master,cue,cueStart,span,level);
        });
      });
      elapsed+=duration;
    }

    status.textContent="Mezclando audio en memoria y comprobando códecs MP4...";
    const mixedAudio=await audioCtx.startRendering();
    const media=await import("https://cdn.jsdelivr.net/npm/mediabunny@1.66.5/+esm");
    const {Output,BufferTarget,CanvasSource,AudioBufferSource,Mp4OutputFormat,Quality,getFirstEncodableVideoCodec,getFirstEncodableAudioCodec}=media;
    const format=new Mp4OutputFormat();
    const videoQuality=new Quality({bitrate:1500000});
    const audioQuality=new Quality({bitrate:96000});
    const videoCodec=await getFirstEncodableVideoCodec(format.getSupportedVideoCodecs(),{
      width:canvas.width,height:canvas.height,quality:videoQuality,hardwareAcceleration:"prefer-software"
    });
    const audioCodec=await getFirstEncodableAudioCodec(format.getSupportedAudioCodecs(),{
      numberOfChannels:1,sampleRate,quality:audioQuality
    });
    if(!videoCodec||!audioCodec)
      throw new Error("Este navegador no dispone de codificadores MP4 H.264/AAC por software compatibles. No se activará GPU ni servicios externos.");
    const target=new BufferTarget();
    const output=new Output({format,target});
    const videoSource=new CanvasSource(canvas,{
      codec:videoCodec,quality:videoQuality,hardwareAcceleration:"prefer-software",
      latencyMode:"quality",keyFrameInterval:2
    });
    const audioSource=new AudioBufferSource({codec:audioCodec,quality:audioQuality});
    output.addVideoTrack(videoSource,{frameRate:24});
    output.addAudioTrack(audioSource);
    output.setMetadataTags({title:manifest.title||"VIDEO STUDIO AI",artist:"VIDEO STUDIO AI"});
    await output.start();
    const framesPerSecond=24,totalFrames=Math.round(manifest.targetSeconds*framesPerSecond);
    let frameIndex=0;
    for(const item of prepared){
      const frames=Math.round(item.duration*framesPerSecond);
      for(let localFrame=0;localFrame<frames;localFrame++){
        const progress=frames<=1?1:localFrame/(frames-1);
        await window.VSAMotionEngine.draw(ctx,canvas,item.segment,progress,item.image,item.rig);
        await videoSource.add(frameIndex/framesPerSecond,1/framesPerSecond);
        frameIndex++;
        if(frameIndex%120===0||frameIndex===totalFrames)
          status.textContent="Renderizado acelerado por fotogramas · "+Math.round(frameIndex/totalFrames*100)+"% · "+frameIndex+" / "+totalFrames;
      }
      window.VSARigEngine?.releaseSegment?.(item.segment);
    }
    await audioSource.add(mixedAudio);
    videoSource.close();audioSource.close();
    status.textContent="Finalizando MP4 H.264/AAC mediante WebCodecs por software...";
    await output.finalize();
    const buffer=target.buffer;
    if(!buffer||!buffer.byteLength)throw new Error("El renderizador no produjo un MP4 válido.");
    const blob=new Blob([buffer],{type:"video/mp4"});
    const url=URL.createObjectURL(blob);
    const preview=$("video-preview"),link=$("video-download");
    if(preview){preview.src=url;$("video-preview-wrap")?.classList.remove("hidden");}
    if(link){link.href=url;link.download="video-studio-ai-pelicula.mp4";link.textContent="Descargar película MP4";}
    window.dispatchEvent(new CustomEvent("vsa-video-created",{detail:{blob,extension:"mp4",mime:"video/mp4"}}));
    status.textContent="MP4 H.264/AAC terminado: "+segments.length+" segmentos · "+Math.floor(manifest.targetSeconds/60)+" min. Imágenes maestras asignadas sin regeneración ni movimientos de cámara; audio mezclado y codificación por software.";
    return blob;
  }
  window.VSAFilmRenderer={renderFilm};
})();