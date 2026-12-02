(() => {
  "use strict";
  const $=id=>document.getElementById(id);
  function cueTone(ctx,dest,when,freq,duration,volume=.035,wave="sine"){
    if(duration<=0)return;
    const osc=ctx.createOscillator(),gain=ctx.createGain();
    osc.type=wave;osc.frequency.setValueAtTime(freq,when);
    gain.gain.setValueAtTime(.0001,when);gain.gain.linearRampToValueAtTime(volume,when+.04);
    gain.gain.setValueAtTime(volume,when+duration*.7);gain.gain.linearRampToValueAtTime(.0001,when+duration);
    osc.connect(gain);gain.connect(dest);osc.start(when);osc.stop(when+duration+.02);
  }
  function cueMusicPluck(ctx,dest,when,frequency,duration,volume=.025){
    const osc=ctx.createOscillator(),filter=ctx.createBiquadFilter(),gain=ctx.createGain();
    osc.type="triangle";osc.frequency.setValueAtTime(frequency,when);
    filter.type="lowpass";filter.frequency.value=2400;filter.Q.value=.55;
    gain.gain.setValueAtTime(.0001,when);gain.gain.exponentialRampToValueAtTime(volume,when+.018);
    gain.gain.exponentialRampToValueAtTime(.0001,when+duration);
    osc.connect(filter);filter.connect(gain);gain.connect(dest);osc.start(when);osc.stop(when+duration+.02);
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
  async function renderFilm(manifest,status){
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
    const natural=await window.VSANaturalAudio.load(audioCtx,naturalCues,message=>{status.textContent=message;});
    const master=audioCtx.createGain(),limiter=audioCtx.createDynamicsCompressor();
    limiter.threshold.value=-10;limiter.knee.value=3;limiter.ratio.value=12;limiter.attack.value=.003;limiter.release.value=.18;
    master.gain.value=.88;master.connect(limiter);limiter.connect(audioCtx.destination);
    const music=audioCtx.createGain();music.gain.value=dialogueBuffers.size?.16:.24;music.connect(master);
    const scoreForDirective=directive=>/suspenso|suspense|misterio|tensión|tension/i.test(directive)
      ?[146.83,174.61,220,293.66]
      :/acción|accion|persecución|persecucion|adrenalina/i.test(directive)
        ?[196,246.94,293.66,392]
        :/romántica|romantica|romance/i.test(directive)
          ?[261.63,329.63,392,523.25]:[220,261.63,329.63,392];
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
      const segmentStart=elapsed+.08;
      (Array.isArray(segment.audioSources)?segment.audioSources:[]).forEach(source=>{
        const offset=Math.max(0,Math.min(duration,Number(source.offsetSeconds)||0));
        const span=Math.max(0,Math.min(duration-offset,Number(source.durationSeconds)||0));
        const directives=[...String(source.text||"").matchAll(/\(([^()]{2,500})\)/g)].map(match=>match[1].toLowerCase());
        const musicDirective=directives.find(value=>/(música|musica|banda sonora|score)/i.test(value)&&!/(sin música|sin musica|no music)/i.test(value));
        if(!musicDirective||span<=0)return;
        const score=scoreForDirective(musicDirective),beat=/acción|accion|persecución|persecucion/i.test(musicDirective)?.34:.48;
        for(let t=0,n=0;t<span;t+=beat,n++){
          const root=score[n%score.length],at=segmentStart+offset+t;
          cueMusicPluck(audioCtx,music,at,root,.34,.035);
          if(n%3===1)cueMusicPluck(audioCtx,music,at+.12,root*2,.22,.009);
        }
      });
      (segment.dialogues||[]).forEach((line,index)=>{
        const buffer=dialogueBuffers.get(segment.id+":"+index);
        if(!buffer)throw new Error("Falta el audio Speechify aprobado de "+line.character+" en "+segment.id+".");
        const voice=audioCtx.createBufferSource(),gain=audioCtx.createGain(),voiceFilter=audioCtx.createBiquadFilter(),voiceCompressor=audioCtx.createDynamicsCompressor();
        voice.buffer=buffer;
        let energy=0,count=0,peak=0;
        for(let channel=0;channel<buffer.numberOfChannels;channel++){
          const samples=buffer.getChannelData(channel),stride=Math.max(1,Math.floor(samples.length/16000));
          for(let n=0;n<samples.length;n+=stride){const sample=Math.abs(samples[n]);energy+=sample*sample;count++;peak=Math.max(peak,sample);}
        }
        const rms=Math.sqrt(energy/Math.max(1,count));
        if(buffer.duration<.15||rms<.0005||peak<.002)throw new Error("Una voz quedó vacía o casi inaudible; se canceló la exportación para no entregar una película sin diálogo.");
        gain.gain.value=Math.min(8,.24/Math.max(.0001,rms),.90/Math.max(.0001,peak));
        voiceFilter.type="highpass";voiceFilter.frequency.value=85;
        voiceCompressor.threshold.value=-18;voiceCompressor.knee.value=8;voiceCompressor.ratio.value=4;
        voiceCompressor.attack.value=.003;voiceCompressor.release.value=.16;
        voice.connect(gain);gain.connect(voiceFilter);voiceFilter.connect(voiceCompressor);voiceCompressor.connect(master);
        const at=Number.isFinite(line.atSeconds)?line.atSeconds:Math.min(duration-.5,.6+(index*duration/Math.max(1,segment.dialogues.length)));
        voice.start(segmentStart+Math.max(0,Math.min(duration-.1,at)));
      });
      (Array.isArray(segment.audioSources)?segment.audioSources:[]).forEach(source=>{
        const offset=Math.max(0,Math.min(duration,Number(source.offsetSeconds)||0));
        const span=Math.max(0,Math.min(duration-offset,Number(source.durationSeconds)||0));
        if(span<=0)return;
        const cueStart=segmentStart+offset;
        const cues=Array.isArray(source.cues)?source.cues:[];
        cues.forEach(cue=>{
          if(window.VSANaturalAudio.assetKeys([cue]).length){
            const level=(segment.dialogues||[]).length?.66:.88;
            natural.play(master,cue,cueStart,span,level);
          }else if(cue==="impact"||cue==="impacto"){
            cueTone(audioCtx,master,cueStart,105,.22,.035,"triangle");
          }else if(cue==="cups"||cue==="tazas_vasos"){
            for(let k=0;k<3;k++){
              const at=cueStart+Math.min(Math.max(0,span-.2),.35+k*Math.min(1.2,span/4));
              cueTone(audioCtx,master,at,1450+k*170,.12,.012,"sine");
              cueTone(audioCtx,master,at+.04,2100+k*90,.08,.007,"sine");
            }
          }else if(cue==="laughter"||cue==="risas"){
            cueTone(audioCtx,master,cueStart+Math.min(.25,span*.15),520,.18,.006,"triangle");
            cueTone(audioCtx,master,cueStart+Math.min(.48,span*.3),650,.18,.005,"triangle");
          }else if(cue==="cash"||cue==="caja_registradora"){
            cueTone(audioCtx,master,cueStart+.12,1450,.08,.012,"sine");
            cueTone(audioCtx,master,cueStart+.28,1750,.08,.010,"sine");
          }else if(cue==="medical"||cue==="alarm"||cue==="school_bell"||cue==="church_bell"){
            cueTone(audioCtx,master,cueStart+Math.min(.12,span*.1),880,.45,.012,"sine");
          }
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