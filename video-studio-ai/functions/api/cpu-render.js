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
      "user-agent":"VIDEO-STUDIO-AI/9apes-cpu-render",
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
async function inspectGithubRunner(jobId,createdAt,env){
  const token=String(env.GITHUB_ACTIONS_DISPATCH_TOKEN||"");
  if(token.length<30)return {status:"dispatch_unknown",message:"No se puede verificar la asignación del runner: falta el token de consulta de GitHub."};
  const ref=String(env.GITHUB_ACTIONS_REF||"main");
  const headers={
    "user-agent":"VIDEO-STUDIO-AI/9apes-cpu-render",
    authorization:"Bearer "+token,
    accept:"application/vnd.github+json",
    "x-github-api-version":"2022-11-28"
  };
  try{
    const runsResponse=await fetch("https://api.github.com/repos/"+REPOSITORY+"/actions/runs?event=workflow_dispatch&branch="+encodeURIComponent(ref)+"&per_page=100",{headers});
    if(!runsResponse.ok)return {status:"dispatch_unknown",message:"GitHub aceptó el envío, pero no se pudo consultar la ejecución (HTTP "+runsResponse.status+")."};
    const runsBody=await runsResponse.json();
    const matchingRuns=(runsBody.workflow_runs||[]).filter(item=>item.event==="workflow_dispatch");
    const expectedName="9apes CPU render "+jobId;
    let run=matchingRuns.find(item=>item.display_title===expectedName);
    if(!run&&createdAt){
      const submittedAt=Date.parse(createdAt);
      const nearby=matchingRuns.filter(item=>Number.isFinite(submittedAt)&&Math.abs(Date.parse(item.created_at)-submittedAt)<=90000);
      if(nearby.length===1)run=nearby[0];
      else if(nearby.length>1)return {status:"dispatch_unknown",message:"Hay varias ejecuciones cercanas en GitHub y no es seguro asociar una al trabajo. No se afirmará que un runner está asignado."};
    }
    if(!run)return {status:"dispatching",message:"GitHub aceptó la solicitud; todavía no aparece una ejecución verificable para este trabajo."};
    const jobsResponse=await fetch("https://api.github.com/repos/"+REPOSITORY+"/actions/runs/"+run.id+"/jobs?per_page=30",{headers});
    if(!jobsResponse.ok)return {status:"dispatch_unknown",runId:run.id,message:"Se encontró el workflow, pero no se pudo verificar la asignación del runner (HTTP "+jobsResponse.status+")."};
    const jobsBody=await jobsResponse.json();
    const runnerJob=(jobsBody.jobs||[]).find(item=>item.name==="render");
    if(!runnerJob)return {status:"dispatch_unknown",runId:run.id,message:"El workflow existe, pero GitHub todavía no expone su trabajo de render."};
    const runnerName=String(runnerJob.runner_name||"");
    if(runnerJob.status==="queued"&&!runnerName)
      return {status:"waiting_runner",runId:run.id,runnerName:"",message:"GitHub mantiene el trabajo pendiente; ningún runner 9apes lo ha tomado todavía."};
    if(runnerJob.status==="in_progress"&&runnerName)
      return {status:"starting",runId:run.id,runnerName,message:"Runner 9apes asignado ("+runnerName+"); preparando el render CPU."};
    if(runnerJob.status==="completed"&&runnerJob.conclusion!=="success")
      return {status:"failed",runId:run.id,runnerName,message:"El trabajo de GitHub terminó con resultado "+String(runnerJob.conclusion||"desconocido")+". Revisa el registro de Actions."};
    if(run.status==="completed"&&run.conclusion!=="success")
      return {status:"failed",runId:run.id,runnerName,message:"El workflow de GitHub terminó con resultado "+String(run.conclusion||"desconocido")+". Revisa el registro de Actions."};
    return {status:"dispatching",runId:run.id,runnerName,message:"GitHub encontró la ejecución, pero todavía no confirma que el runner haya iniciado el trabajo."};
  }catch(error){
    return {status:"dispatch_unknown",message:"No se pudo verificar el estado del runner en GitHub: "+String(error?.message||error).slice(0,180)};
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
    const probeId="00000000-0000-4000-8000-000000000000";
    const [reservationProbe,sessionProbe]=await Promise.all([
      supabase(auth,"/rest/v1/rpc/reserve_vsa_9apes_runner_minutes",{
        method:"POST",headers:{"content-type":"application/json"},
        body:JSON.stringify({p_job_id:probeId})
      }),
      supabase(auth,"/rest/v1/rpc/save_vsa_cpu_job_session",{
        method:"POST",headers:{"content-type":"application/json"},
        body:JSON.stringify({p_job_id:probeId,p_access_token:"x".repeat(50),p_refresh_token:"y".repeat(30),p_expires_at:0})
      })
    ]);
    const schemaReady=reservationProbe.body?.code==="42501"&&sessionProbe.body?.code==="42501";
    const dispatchReady=Boolean(env.GITHUB_ACTIONS_DISPATCH_TOKEN);
    const configured=dispatchReady&&schemaReady;
    const missing=[
      !dispatchReady?"GITHUB_ACTIONS_DISPATCH_TOKEN en Cloudflare Pages":null,
      !schemaReady?"migración 202612030002_9apes_on_demand_cpu_jobs.sql en Supabase":null
    ].filter(Boolean);
    return json({
      ok:true,available:configured,mode:"9apes-on-demand-cpu",
      runner:"9apes-2vcpu-ubuntu-2404",
      maxDurationSeconds:1200,maxSegments:80,gpu:false,
      capabilities:{
        maxDurationSeconds:1200,maxSegments:80,gpu:false,
        testedDurationSeconds:15,testedRealAudio:true,
        testedSpeechifyDialogue:false,testedRigMotion:false
      },
      missing,
      message:configured
        ?"La API y el esquema de Supabase están preparados para despachar trabajos 2D bajo demanda. Falta confirmar la primera ejecución real en 9apes."
        :"No conectado: "+(missing.join("; ")||"configuración incompleta")+". No se iniciará producción local ni se utilizará un servicio de pago."
    });
  }
  if(!UUID.test(id))return json({ok:false,error:"invalid_job_id"},400);
  const result=await supabase(auth,"/rest/v1/video_jobs?select=id,status,progress,output_path,error_message,payload,updated_at,created_at&id=eq."+encodeURIComponent(id)+"&user_id=eq."+encodeURIComponent(auth.user.id));
  if(!result.response.ok)return json({ok:false,error:"job_lookup_failed",message:"No se pudo consultar el trabajo en Supabase."},502);
  if(!Array.isArray(result.body)||!result.body.length)return json({ok:false,error:"job_not_found"},404);
  const job=mapJob(result.body[0]);
  if(job.status==="queued"){
    const runner=await inspectGithubRunner(id,result.body[0].created_at,env);
    job.status=runner.status;
    job.runner={runId:runner.runId||null,name:runner.runnerName||null};
    if(runner.status==="failed")job.error=runner.message;
    job.statusMessage=runner.message;
  }
  return json({ok:true,job});
}
export async function onRequestPost({request,env}){
  const auth=await authenticate(request,env);if(auth.error)return auth.error;
  if(!env.GITHUB_ACTIONS_DISPATCH_TOKEN)
    return failClosed("Falta el secreto GITHUB_ACTIONS_DISPATCH_TOKEN en Cloudflare Pages.",503);
  const body=await request.json().catch(()=>null);
  const manifest=body?.manifest;
  if(!manifest||typeof body.refreshToken!=="string"||!body.refreshToken.trim()||!Array.isArray(manifest.segments))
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
    await supabase(auth,"/rest/v1/rpc/fail_vsa_9apes_cpu_job",{
      method:"POST",headers:{"content-type":"application/json"},
      body:JSON.stringify({p_job_id:jobId,p_message:"Tope preventivo mensual de 2,900 minutos alcanzado o falta la migración de presupuesto."})
    });
    return failClosed("Se alcanzó el tope preventivo mensual de 2,900 minutos de runner de esta aplicación, o falta aplicar la migración 202612030002_9apes_on_demand_cpu_jobs.sql. No se reservarán minutos adicionales.",429);
  }
  const saved=await supabase(auth,"/rest/v1/rpc/save_vsa_cpu_job_session",{
    method:"POST",headers:{"content-type":"application/json"},
    body:JSON.stringify({
      p_job_id:jobId,p_access_token:auth.token,p_refresh_token:body.refreshToken,
      p_expires_at:Number(body.expiresAt)||0
    })
  });
  if(!saved.response.ok){
    await supabase(auth,"/rest/v1/rpc/release_vsa_9apes_runner_minutes",{
      method:"POST",headers:{"content-type":"application/json"},
      body:JSON.stringify({p_job_id:jobId})
    });
    const rpcCode=String(saved.body?.code||"");
    const rpcMessage=String(saved.body?.message||saved.body?.hint||"").slice(0,220);
    const schemaMissing=rpcCode==="PGRST202"||rpcCode==="PGRST204"||rpcCode==="42P01"||rpcCode==="42883";
    const ownerMismatch=rpcCode==="42501";
    const safeReason=schemaMissing
      ?"Supabase no encuentra la función o tabla de sesiones privadas (código "+rpcCode+"). Recarga el esquema de la API y verifica la migración 202612030002."
      :ownerMismatch
        ?"Supabase rechazó la sesión temporal o el propietario del trabajo (código 42501). Verifica que el trabajo siga en cola y pertenezca al usuario autenticado."
        :"Supabase rechazó el guardado de la sesión temporal"+(rpcCode?" (código "+rpcCode+")":"")+". "+rpcMessage;
    await supabase(auth,"/rest/v1/rpc/fail_vsa_9apes_cpu_job",{
      method:"POST",headers:{"content-type":"application/json"},
      body:JSON.stringify({p_job_id:jobId,p_message:safeReason})
    });
    return failClosed(safeReason,503);
  }
  try{
    await dispatchTo9apes(jobId,env);
  }catch(error){
    const message=String(error?.message||error).slice(0,500);
    await supabase(auth,"/rest/v1/rpc/release_vsa_9apes_runner_minutes",{
      method:"POST",headers:{"content-type":"application/json"},
      body:JSON.stringify({p_job_id:jobId})
    });
    await supabase(auth,"/rest/v1/rpc/fail_vsa_9apes_cpu_job",{
      method:"POST",headers:{"content-type":"application/json"},
      body:JSON.stringify({p_job_id:jobId,p_message:message})
    });
    return failClosed(message,503);
  }
  return json({ok:true,job:{id:jobId,status:"dispatching",progress:0},mode:"9apes-on-demand-cpu"},202);
}
