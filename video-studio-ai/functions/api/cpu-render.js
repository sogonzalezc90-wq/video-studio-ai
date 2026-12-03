const json=(body,status=200)=>new Response(JSON.stringify(body),{
  status,headers:{"content-type":"application/json; charset=utf-8","cache-control":"no-store"}
});
const REPOSITORY="sogonzalezc90-wq/video-studio-ai";
const WORKFLOW="9apes-on-demand-cpu-render.yml";
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

async function authenticate(request,env){
  const authorization=request.headers.get("authorization")||"";
  const token=authorization.startsWith("Bearer ")?authorization.slice(7):"";
  if(!token)return {error:json({ok:false,error:"unauthorized",message:"Inicia sesión para enviar el video al runner CPU."},401)};
  if(!env.SUPABASE_URL||!env.SUPABASE_ANON_KEY)
    return {error:json({ok:false,error:"supabase_config_missing"},503)};
  const response=await fetch(env.SUPABASE_URL.replace(/\/$/,"")+"/auth/v1/user",{
    headers:{apikey:env.SUPABASE_ANON_KEY,authorization:"Bearer "+token}
  });
  if(!response.ok)return {error:json({ok:false,error:"invalid_session",message:"La sesión de Supabase expiró."},401)};
  return {token,user:await response.json(),base:env.SUPABASE_URL.replace(/\/$/,""),key:env.SUPABASE_ANON_KEY};
}
async function supabase(auth,path,init={}){
  const response=await fetch(auth.base+path,{...init,headers:{
    apikey:auth.key,authorization:"Bearer "+auth.token,
    ...(init.headers||{})
  }});
  const body=await response.json().catch(()=>null);
  return {response,body};
}
function failClosed(message,status=503){
  return json({ok:false,error:"9apes_cpu_unavailable",message:message+" No se iniciará producción local ni se utilizará un servicio de pago."},status);
}
async function dispatchTo9apes(jobId,env){
  const token=String(env.GITHUB_ACTIONS_DISPATCH_TOKEN||"");
  if(token.length<30)throw new Error("Falta el secreto GITHUB_ACTIONS_DISPATCH_TOKEN en Cloudflare Pages.");
  const ref=String(env.GITHUB_ACTIONS_REF||"main");
  const response=await fetch("https://api.github.com/repos/"+REPOSITORY+"/actions/workflows/"+WORKFLOW+"/dispatches",{
    method:"POST",
    headers:{
      authorization:"Bearer "+token,accept:"application/vnd.github+json",
      "content-type":"application/json","x-github-api-version":"2022-11-28"
    },
    body:JSON.stringify({ref,inputs:{job_id:jobId}})
  });
  if(response.status!==204){
    const detail=(await response.text().catch(()=>"")).slice(0,350);
    throw new Error("GitHub no aceptó el trabajo 9apes (HTTP "+response.status+"). "+detail);
  }
}
function mapJob(row){
  const payload=row.payload||{};
  return {
    id:row.id,
    status:row.status==="processing"?"rendering":row.status==="assembling"?"uploading":row.status,
    progress:Number(row.progress)||0,
    result:payload.renderResult||null,
    error:row.error_message||null,
    updatedAt:row.updated_at
  };
}
export async function onRequestGet({request,env}){
  const auth=await authenticate(request,env);if(auth.error)return auth.error;
  const id=new URL(request.url).searchParams.get("id");
  if(!id){
    const configured=Boolean(env.GITHUB_ACTIONS_DISPATCH_TOKEN);
    return json({
      ok:true,available:configured,mode:"9apes-on-demand-cpu",
      runner:"9apes-2vcpu-ubuntu-2404",
      maxDurationSeconds:1200,maxSegments:80,gpu:false,
      missing:[
        !env.GITHUB_ACTIONS_DISPATCH_TOKEN?"GITHUB_ACTIONS_DISPATCH_TOKEN":null,
        !env.SUPABASE_SERVICE_ROLE_KEY?"SUPABASE_SERVICE_ROLE_KEY (GitHub Actions secret)":null,
        !env.APP_ORIGIN?"APP_ORIGIN (GitHub Actions variable)":null
      ].filter(Boolean),
      message:configured
        ?"El despacho bajo demanda está configurado; falta validar un MP4 real en el runner 9apes antes de habilitar producción."
        :"La conexión 9apes bajo demanda todavía no tiene todos los secretos. No se ejecutará localmente ni se usará un servicio de pago."
    });
  }
  if(!UUID.test(id))return json({ok:false,error:"invalid_job_id"},400);
  const result=await supabase(auth,"/rest/v1/video_jobs?select=id,status,progress,output_path,error_message,payload,updated_at&id=eq."+encodeURIComponent(id)+"&user_id=eq."+encodeURIComponent(auth.user.id));
  if(!result.response.ok)return json({ok:false,error:"job_lookup_failed",message:"No se pudo consultar el trabajo en Supabase."},502);
  if(!Array.isArray(result.body)||!result.body.length)return json({ok:false,error:"job_not_found"},404);
  return json({ok:true,job:mapJob(result.body[0])});
}
export async function onRequestPost({request,env}){
  const auth=await authenticate(request,env);if(auth.error)return auth.error;
  if(!env.GITHUB_ACTIONS_DISPATCH_TOKEN)
    return failClosed("Falta el secreto GITHUB_ACTIONS_DISPATCH_TOKEN en Cloudflare Pages.",503);
  const body=await request.json().catch(()=>null);
  const manifest=body?.manifest;
  if(!manifest||typeof body.refreshToken!=="string"||!Array.isArray(manifest.segments))
    return json({ok:false,error:"invalid_render_request",message:"Faltan el manifiesto 2D y la sesión de Supabase."},400);
  const projectId=String(manifest.projectId||"");
  const duration=Number(manifest.targetSeconds);
  const segments=manifest.segments;
  if(!UUID.test(projectId)||!Number.isInteger(duration)||duration<15||duration>1200||!segments.length||segments.length>80)
    return json({ok:false,error:"invalid_manifest",message:"La producción debe tener proyecto válido, duración de 15 a 1,200 segundos y de 1 a 80 segmentos."},400);
  if(segments.some(segment=>!segment.assets?.image?.id||!segment.assets?.image?.storagePath))
    return json({ok:false,error:"missing_master_image",message:"Cada segmento debe conservar su imagen maestra guardada en Supabase."},400);
  const project=await supabase(auth,"/rest/v1/projects?select=id&id=eq."+encodeURIComponent(projectId)+"&user_id=eq."+encodeURIComponent(auth.user.id));
  if(!project.response.ok||!Array.isArray(project.body)||!project.body.length)
    return json({ok:false,error:"project_not_owned",message:"El proyecto no pertenece a esta cuenta."},403);
  const segmentSeconds=Number(manifest.maxSegmentSeconds)===15?15:30;
  const prompt=String(manifest.title||"Producción 2D VIDEO STUDIO AI")+" · "+segments.map(s=>String(s.visualPrompt||s.description||"")).join(" ").slice(0,2500);
  const inserted=await supabase(auth,"/rest/v1/video_jobs",{
    method:"POST",headers:{"content-type":"application/json",prefer:"return=representation"},
    body:JSON.stringify({
      user_id:auth.user.id,project_id:projectId,prompt:prompt.length>=30?prompt:prompt.padEnd(30," "),
      duration_seconds:duration,segment_seconds:segmentSeconds,total_segments:segments.length,
      status:"queued",progress:0,completed_segments:0,
      payload:{manifest}
    })
  });
  if(!inserted.response.ok||!Array.isArray(inserted.body)||!inserted.body[0]?.id)
    return json({ok:false,error:"job_persistence_failed",message:"Supabase no pudo guardar el trabajo antes de iniciar el runner."},502);
  const jobId=inserted.body[0].id;
  const reservation=await supabase(auth,"/rest/v1/rpc/reserve_vsa_9apes_runner_minutes",{
    method:"POST",headers:{"content-type":"application/json"},
    body:JSON.stringify({p_job_id:jobId})
  });
  if(!reservation.response.ok||reservation.body!==true){
    await supabase(auth,"/rest/v1/video_jobs?id=eq."+encodeURIComponent(jobId),{
      method:"PATCH",headers:{"content-type":"application/json"},
      body:JSON.stringify({status:"failed",error_message:"Tope preventivo mensual de 2,400 minutos 9apes alcanzado o falta la migración de presupuesto."})
    });
    return failClosed("Se alcanzó el tope preventivo mensual de 2,400 minutos de runner de esta aplicación, o falta aplicar la migración 202612030001_secure_cpu_job_sessions.sql. No se reservarán minutos adicionales.",429);
  }
  const saved=await supabase(auth,"/rest/v1/rpc/save_vsa_cpu_job_session",{
    method:"POST",headers:{"content-type":"application/json"},
    body:JSON.stringify({
      p_job_id:jobId,p_access_token:auth.token,p_refresh_token:body.refreshToken,
      p_expires_at:Number(body.expiresAt)||0
    })
  });
  if(!saved.response.ok){
    await supabase(auth,"/rest/v1/rpc/release_vsa_9apes_runner_minutes",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({p_job_id:jobId})});
    await supabase(auth,"/rest/v1/video_jobs?id=eq."+encodeURIComponent(jobId),{
      method:"PATCH",headers:{"content-type":"application/json"},
      body:JSON.stringify({status:"failed",error_message:"No se pudo guardar la sesión temporal privada. Aplica la migración 202612030001_secure_cpu_job_sessions.sql."})
    });
    return failClosed("No se pudo guardar de forma privada la sesión temporal. Aplica la migración 202612030001_secure_cpu_job_sessions.sql.",503);
  }
  try{
    await dispatchTo9apes(jobId,env);
  }catch(error){
    await supabase(auth,"/rest/v1/rpc/release_vsa_9apes_runner_minutes",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({p_job_id:jobId})});
    const message=String(error?.message||error).slice(0,500);
    await supabase(auth,"/rest/v1/video_jobs?id=eq."+encodeURIComponent(jobId),{
      method:"PATCH",headers:{"content-type":"application/json"},
      body:JSON.stringify({status:"failed",error_message:message})
    });
    return failClosed(message,503);
  }
  return json({ok:true,job:{id:jobId,status:"queued",progress:0},mode:"9apes-on-demand-cpu"},202);
}
