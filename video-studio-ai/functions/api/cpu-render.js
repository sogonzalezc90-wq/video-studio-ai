const json=(body,status=200)=>new Response(JSON.stringify(body),{
  status,headers:{"content-type":"application/json; charset=utf-8","cache-control":"no-store"}
});
async function authenticate(request,env){
  const authorization=request.headers.get("authorization")||"";
  const token=authorization.startsWith("Bearer ")?authorization.slice(7):"";
  if(!token)return {error:json({ok:false,error:"unauthorized",message:"Inicia sesión para enviar el video al CPU remoto."},401)};
  if(!env.SUPABASE_URL||!env.SUPABASE_ANON_KEY)
    return {error:json({ok:false,error:"supabase_config_missing"},503)};
  const response=await fetch(env.SUPABASE_URL.replace(/\/$/,"")+"/auth/v1/user",{
    headers:{apikey:env.SUPABASE_ANON_KEY,authorization:"Bearer "+token}
  });
  if(!response.ok)return {error:json({ok:false,error:"invalid_session",message:"La sesión de Supabase expiró."},401)};
  return {token,user:await response.json()};
}
function workerConfig(env){
  const base=String(env.CPU_RENDER_URL||"").replace(/\/$/,"");
  const token=String(env.CPU_RENDER_TOKEN||"");
  return base.startsWith("https://")&&token.length>=32?{base,token}:null;
}
async function forward(url,token,init={}){
  const response=await fetch(url,{...init,headers:{
    ...(init.headers||{}),authorization:"Bearer "+token
  }});
  const body=await response.json().catch(()=>({ok:false,error:"invalid_worker_response"}));
  return json(body,response.status);
}
export async function onRequestGet({request,env}){
  const auth=await authenticate(request,env);if(auth.error)return auth.error;
  const config=workerConfig(env);
  if(!config){
    const base=String(env.CPU_RENDER_URL||"").trim();
    const token=String(env.CPU_RENDER_TOKEN||"");
    const missing=[];
    if(!base)missing.push("CPU_RENDER_URL");
    else if(!base.startsWith("https://"))missing.push("CPU_RENDER_URL debe usar HTTPS");
    if(!token)missing.push("CPU_RENDER_TOKEN");
    else if(token.length<32)missing.push("CPU_RENDER_TOKEN debe tener al menos 32 caracteres");
    return json({ok:true,available:false,mode:"cpu-remote-not-configured",missing,
      message:"Configuración incompleta del trabajador CPU remoto: "+(missing.join("; ")||"URL o token no válidos")+". No se iniciará producción local ni se utilizará un servicio de pago."});
  }
  const id=new URL(request.url).searchParams.get("id");
  if(!id){
    try{
      const healthResponse=await fetch(config.base+"/health",{
        headers:{accept:"application/json"},
        signal:AbortSignal.timeout(5000)
      });
      const health=await healthResponse.json().catch(()=>({}));
      if(!healthResponse.ok||!health.ok||health.mode!=="cpu-only"||health.gpu!==false)
        return json({ok:true,available:false,mode:"cpu-remote-unhealthy",message:"El trabajador CPU remoto no superó la comprobación de salud."},503);
      const capabilityResponse=await fetch(config.base+"/v1/capabilities",{
        headers:{authorization:"Bearer "+config.token,accept:"application/json"},
        signal:AbortSignal.timeout(5000)
      });
      const capabilities=await capabilityResponse.json().catch(()=>({}));
      const pendingChecks=[];
      if(!capabilityResponse.ok||!capabilities.ok)pendingChecks.push("endpoint autenticado de capacidades");
      if(capabilities.mode!=="cpu-only"||capabilities.gpu!==false)pendingChecks.push("ejecución exclusivamente CPU, sin GPU");
      if(Number(capabilities.maxDurationSeconds)<1200)pendingChecks.push("límite configurado de 20 minutos");
      if(Number(capabilities.maxSegments)<80)pendingChecks.push("límite configurado de 80 segmentos");
      if(Number(capabilities.testedDurationSeconds)<15||Number(capabilities.testedSegments)<1)pendingChecks.push("MP4 real de prueba de 15 segundos");
      if(capabilities.testedRealAudio!==true)pendingChecks.push("pista de audio real");
      if(capabilities.testedSpeechifyDialogue!==true)pendingChecks.push("diálogo Speechify sincronizado");
      if(capabilities.testedRigMotion!==true)pendingChecks.push("movimiento comprobado de personajes/objetos");
      if(pendingChecks.length)
        return json({ok:true,available:false,mode:"cpu-remote-capability-mismatch",pendingChecks,
          message:"Producción bloqueada. Validaciones pendientes: "+pendingChecks.join("; ")+". No se consumirán imágenes ni minutos CPU."},503);
      return json({ok:true,available:true,mode:"cpu-only",health:{
        architecture:health.architecture,cpuThreads:health.cpuThreads,
        totalMemoryBytes:health.totalMemoryBytes,active:health.active,queued:health.queued
      },capabilities:{
        renderer:capabilities.renderer,maxDurationSeconds:capabilities.maxDurationSeconds,
        maxSegments:capabilities.maxSegments,concurrency:capabilities.concurrency,
        testedDurationSeconds:capabilities.testedDurationSeconds,
        testedSegments:capabilities.testedSegments,
        testedRealAudio:capabilities.testedRealAudio,
        testedSpeechifyDialogue:capabilities.testedSpeechifyDialogue,
        testedRigMotion:capabilities.testedRigMotion
      }});
    }catch{
      return json({ok:true,available:false,mode:"cpu-remote-unreachable",message:"No se pudo contactar el trabajador CPU remoto."},503);
    }
  }
  if(!id)return json({ok:true,available:true,mode:"cpu-only"});
  if(!/^[0-9a-f-]{36}$/i.test(id))return json({ok:false,error:"invalid_job_id"},400);
  return forward(config.base+"/v1/jobs/"+id,config.token,{
    method:"GET",headers:{"x-vsa-user-id":auth.user.id}
  });
}
export async function onRequestPost({request,env}){
  const auth=await authenticate(request,env);if(auth.error)return auth.error;
  const config=workerConfig(env);
  if(!config)return json({ok:false,error:"cpu_worker_not_configured",message:"El trabajador CPU remoto todavía no está conectado. No se iniciará el render local ni se utilizará un servicio de pago."},503);
  const body=await request.json().catch(()=>null);
  if(!body||!body.manifest||typeof body.refreshToken!=="string")
    return json({ok:false,error:"invalid_render_request",message:"Faltan la sesión y el manifiesto de producción."},400);
  return forward(config.base+"/v1/jobs",config.token,{
    method:"POST",
    headers:{"content-type":"application/json","x-vsa-user-id":auth.user.id},
    body:JSON.stringify({
      accessToken:auth.token,
      refreshToken:body.refreshToken,
      expiresAt:Number(body.expiresAt)||0,
      manifest:body.manifest
    })
  });
}
