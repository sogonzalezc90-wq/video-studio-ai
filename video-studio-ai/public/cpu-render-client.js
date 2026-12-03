(() => {
  "use strict";
  const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
  async function renderFilm(manifest,status){
    if(!manifest||!Array.isArray(manifest.segments))throw new Error("No hay un manifiesto 2D válido para enviar al runner 9apes.");
    const supabase=window.VSASupabaseClient?.();
    if(!supabase)throw new Error("Conecta tu sesión de Supabase antes de iniciar la producción remota.");
    const {data,error}=await supabase.auth.getSession();
    if(error||!data?.session?.access_token||!data?.session?.refresh_token)
      throw new Error("La sesión de Supabase expiró. Vuelve a iniciar sesión antes de enviar el render.");
    const session=data.session;
    const workerReady=await checkAvailability(status);
    if(!workerReady)
      throw new Error(status?.textContent||"El runner CPU de 9apes no está listo. No se iniciará el render ni se utilizará el procesador local.");
    if(status)status.textContent="Enviando manifiesto e imágenes maestras al runner CPU de 9apes remoto…";
    const response=await fetch("/api/cpu-render",{
      method:"POST",
      headers:{"content-type":"application/json",authorization:"Bearer "+session.access_token},
      body:JSON.stringify({
        refreshToken:session.refresh_token,
        expiresAt:session.expires_at||0,
        manifest
      })
    });
    const submitted=await response.json().catch(()=>({}));
    if(!response.ok||!submitted.ok||!submitted.job?.id)
      throw new Error(submitted.message||"El trabajador CPU no aceptó el trabajo (HTTP "+response.status+").");
    const id=submitted.job.id;
    const deadline=Date.now()+24*60*60*1000;
    let lastStatus="";
    while(Date.now()<deadline){
      const waitMs=(lastStatus==="starting"||lastStatus==="rendering"||lastStatus==="uploading")?5000:15000;
      await sleep(waitMs);
      const {data:currentSession,error:sessionError}=await supabase.auth.getSession();
      if(sessionError||!currentSession?.session?.access_token)throw new Error("La sesión de Supabase expiró durante la espera del runner 9apes. Inicia sesión y consulta el trabajo antes de reenviarlo.");
      const poll=await fetch("/api/cpu-render?id="+encodeURIComponent(id),{
        cache:"no-store",headers:{authorization:"Bearer "+currentSession.session.access_token}
      });
      const payload=await poll.json().catch(()=>({}));
      if(!poll.ok||!payload.ok||!payload.job)
        throw new Error(payload.message||"No se pudo consultar el estado del render CPU remoto.");
      const job=payload.job;
      if(status&&job.status!==lastStatus){
        lastStatus=job.status;
        const labels={
          dispatching:"GitHub aceptó la solicitud; verificando la ejecución y el runner 9apes…",
          waiting_runner:"GitHub mantiene el trabajo pendiente: ningún runner 9apes lo ha tomado todavía.",
          dispatch_unknown:"No se pudo verificar la asignación del runner 9apes.",
          queued:"Trabajo guardado; todavía no se ha confirmado el despacho a GitHub.",
          starting:"Iniciando Chromium en modo CPU, sin GPU…",
          rendering:"Animando personajes, objetos y escenas en el CPU remoto…",
          uploading:"Render terminado. Guardando el MP4 privado en Supabase…",
          completed:"MP4 terminado y guardado en tu proyecto.",
          failed:"El trabajador CPU detuvo la producción."
        };
        status.textContent=(job.statusMessage||labels[job.status]||"Procesando en CPU remoto…")
          +(job.runner?.name?" · Runner: "+job.runner.name:"")
          +(job.progress?" "+job.progress+"%":"");
      }else if(status&&job.progress)status.textContent="Render CPU remoto · "+job.progress+"%";
      if(job.status==="failed")throw new Error(job.error||job.statusMessage||"El trabajador CPU no pudo completar el MP4.");
      if(job.status==="completed"){
        if(!job.result?.signedUrl||!job.result?.storagePath)throw new Error("El CPU terminó, pero no devolvió la ruta del MP4.");
        const preview=document.getElementById("video-preview");
        const link=document.getElementById("video-download");
        if(preview){preview.src=job.result.signedUrl;document.getElementById("video-preview-wrap")?.classList.remove("hidden");}
        if(link){link.href=job.result.signedUrl;link.download="video-studio-ai.mp4";link.textContent="Descargar película MP4";}
        manifest.renderOutput={assetId:job.result.assetId,storagePath:job.result.storagePath,storageBucket:"video-renders",bytes:job.result.bytes,mimeType:"video/mp4",createdAt:new Date().toISOString()};
        let manifestSaveError=null;
        try{await window.VSAProductionEngine?.saveManifest?.(manifest);}
        catch(error){manifestSaveError=String(error?.message||error);}
        window.dispatchEvent(new CustomEvent("vsa-video-created",{detail:{assetId:job.result.assetId,storagePath:job.result.storagePath,storageBucket:"video-renders",signedUrl:job.result.signedUrl,mimeType:"video/mp4",remoteCpu:true}}));
        if(status)status.textContent=manifestSaveError
          ?"MP4 terminado y guardado en la biblioteca. El enlace funciona, pero no se pudo actualizar el manifiesto: "+manifestSaveError
          :"MP4 terminado en CPU remoto · "+manifest.segments.length+" segmentos · guardado en la biblioteca privada. Descárgalo y elimina el archivo cuando quieras liberar espacio.";
        return {...job.result,manifestSaved:!manifestSaveError};
      }
    }
    throw new Error("El trabajo sigue en cola o renderizado después de 24 horas. Consulta el estado antes de volver a enviarlo para evitar duplicados.");
  }
  async function checkAvailability(status){
    const set=(message)=>{if(status)status.textContent=message;};
    try{
      const supabase=window.VSASupabaseClient?.();
      if(!supabase){set("Supabase todavía no está inicializado.");return false;}
      const {data,error}=await supabase.auth.getSession();
      if(error||!data?.session?.access_token){set("Inicia sesión para comprobar el trabajador CPU remoto.");return false;}
      const schemaProbe=await supabase.from("project_assets").select("storage_bucket").limit(1);
      if(schemaProbe.error){
        set("Falta preparar la biblioteca de videos en Supabase. Aplica la migración 202612020001_register_cpu_video_assets.sql antes de producir. No se consumirán cuotas de imágenes ni minutos CPU.");
        return false;
      }
      set("Comprobando conexión segura con el trabajador CPU remoto…");
      const response=await fetch("/api/cpu-render",{method:"GET",cache:"no-store",headers:{authorization:"Bearer "+data.session.access_token}});
      const result=await response.json().catch(()=>({}));
      if(!response.ok||!result.available){
        const detail=String(result.message||"El trabajador CPU remoto no está configurado o no responde.");
        const safetyNotice="No se iniciará producción local ni se utilizará un servicio de pago.";
        const statusText=/^No conectado:/i.test(detail)?detail:"No conectado: "+detail;
        set(statusText+(detail.includes(safetyNotice)?"":" "+safetyNotice));
        return false;
      }
      const testedSeconds=Number(result.capabilities?.testedDurationSeconds||0);
      const testedFeatures=[
        result.capabilities?.testedRealAudio?"audio real":"sin audio real validado",
        result.capabilities?.testedSpeechifyDialogue?"voces Speechify":"voces Speechify no validadas",
        result.capabilities?.testedRigMotion?"movimiento de rigs":"movimiento de rigs no validado"
      ];
      set("Configuración del despacho 9apes lista · capacidad declarada: hasta "+(Number(result.capabilities?.maxDurationSeconds||0)/60||"?")+" min y "+(result.capabilities?.maxSegments||"?")+" segmentos. Esta comprobación NO confirma que haya un runner conectado o un CPU asignado; GitHub lo verificará al enviar cada trabajo. Validación técnica registrada: "+testedSeconds+" s · "+testedFeatures.join(" · ")+". Las funciones no marcadas como validadas no se presentan como probadas.");

      return true;
    }catch(error){
      set("No se pudo comprobar el trabajador CPU remoto: "+String(error?.message||error));
      return false;
    }
  }
  document.addEventListener("DOMContentLoaded",()=>{
    const button=document.getElementById("cpu-worker-check");
    const status=document.getElementById("cpu-worker-status");
    button?.addEventListener("click",async()=>{
      button.disabled=true;
      try{await checkAvailability(status);}finally{button.disabled=false;}
    });
  });
  window.VSACpuRenderer={renderFilm,checkAvailability,version:"9apes-on-demand-1"};
})();
