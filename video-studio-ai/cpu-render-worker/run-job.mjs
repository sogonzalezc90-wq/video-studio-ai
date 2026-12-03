import { renderOnCpu } from "./server.mjs";

const base=String(process.env.SUPABASE_URL||"").replace(/\/$/,"");
const serviceKey=String(process.env.SUPABASE_SERVICE_ROLE_KEY||"");
const anonKey=String(process.env.SUPABASE_ANON_KEY||"");
const appOrigin=String(process.env.APP_ORIGIN||"").replace(/\/$/,"");
const jobId=String(process.env.VSA_VIDEO_JOB_ID||"");
if(!base.startsWith("https://")||!serviceKey||!anonKey||!appOrigin.startsWith("https://")||!/^([0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12})$/i.test(jobId))
  throw new Error("Faltan secretos HTTPS o VSA_VIDEO_JOB_ID válido para el trabajo 9apes.");

const headers={apikey:serviceKey,authorization:"Bearer "+serviceKey,"content-type":"application/json"};
async function request(path,init={}){
  const response=await fetch(base+path,{...init,headers:{...headers,...(init.headers||{})}});
  const text=await response.text();
  let body;try{body=text?JSON.parse(text):null;}catch{body=text;}
  if(!response.ok)throw new Error("Supabase HTTP "+response.status+": "+String(typeof body==="string"?body:JSON.stringify(body)).slice(0,400));
  return body;
}
const rows=await request("/rest/v1/video_jobs?select=id,user_id,project_id,status,payload,duration_seconds,total_segments&id=eq."+encodeURIComponent(jobId));
if(!Array.isArray(rows)||rows.length!==1)throw new Error("El trabajo no existe en Supabase.");
const row=rows[0];
if(row.status!=="queued")throw new Error("El trabajo no está en cola (estado: "+row.status+").");
const payload=row.payload||{};
if(!payload.manifest)throw new Error("El trabajo no contiene un manifiesto de producción.");
const sessionRows=await request("/rest/v1/rpc/get_vsa_cpu_job_session",{method:"POST",body:JSON.stringify({p_job_id:jobId})});
const session=Array.isArray(sessionRows)?sessionRows[0]:sessionRows;
if(!session?.access_token||!session?.refresh_token||String(session.user_id)!==String(row.user_id))
  throw new Error("No se pudo recuperar de forma privada la sesión temporal del propietario.");
if(String(payload.manifest.projectId)!==String(row.project_id))throw new Error("El manifiesto no corresponde al proyecto del trabajo.");
const patch=async values=>request("/rest/v1/video_jobs?id=eq."+encodeURIComponent(jobId),{
  method:"PATCH",headers:{"prefer":"return=minimal"},body:JSON.stringify({...values,updated_at:new Date().toISOString(),heartbeat_at:new Date().toISOString()})
});
await patch({status:"processing",progress:1,claimed_at:new Date().toISOString(),attempts:Number(row.attempts||0)+1,error_message:null});
const job={
  id:row.id,user:{id:row.user_id},accessToken:session.access_token,refreshToken:session.refresh_token,
  expiresAt:Number(session.expires_at)||0,manifest:payload.manifest,status:"queued",progress:0,updatedAt:Date.now()
};
try{
  await renderOnCpu(job);
  if(job.status!=="completed"||!job.result?.storagePath||!job.result?.assetId)
    throw new Error(job.error||"El renderizador no confirmó un MP4 guardado en Supabase.");
  await patch({
    status:"completed",progress:100,completed_segments:Number(row.total_segments||0),
    output_path:job.result.storagePath,error_message:null,
    payload:{renderResult:job.result,renderer:"VSAFilmRenderer",mode:"cpu-only",runner:"9apes"}
  });
  process.stdout.write(JSON.stringify({ok:true,jobId,outputPath:job.result.storagePath,assetId:job.result.assetId,bytes:job.result.bytes})+"\n");
}catch(error){
  const message=String(error?.message||error).slice(0,700);
  await patch({status:"failed",progress:0,error_message:message,payload:{renderer:"VSAFilmRenderer",mode:"cpu-only",runner:"9apes",failure:message}});
  await request("/rest/v1/rpc/clear_vsa_cpu_job_session",{method:"POST",body:JSON.stringify({p_job_id:jobId})}).catch(()=>{});
  throw error;
}
