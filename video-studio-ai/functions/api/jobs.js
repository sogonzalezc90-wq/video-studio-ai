const json = (body, status=200) => new Response(JSON.stringify(body), {
  status,
  headers: { "content-type":"application/json; charset=utf-8", "cache-control":"no-store" }
});

const IMAGE_MODEL="@cf/black-forest-labs/flux-2-klein-4b";
const SPEECH_PROVIDER="Speechify AI Build · Simba 3.0";
const SPEECHIFY_MODEL="simba-3.0";
const SPEECHIFY_LANGUAGE="es-MX";
const MAX_PROMPT=3000;
const MAX_SPEECH_TEXT=20000;
const MAX_SPEECH_BATCH_CHARS=21000;

async function speechOutputBytes(output) {
  let audio=typeof ReadableStream!=="undefined"&&output instanceof ReadableStream
    ?output:(output?.audio??output?.data??output);
  if(typeof Response!=="undefined"&&audio instanceof Response)
    return new Uint8Array(await audio.arrayBuffer());
  if(typeof ReadableStream!=="undefined"&&audio instanceof ReadableStream)
    return new Uint8Array(await new Response(audio).arrayBuffer());
  if(audio instanceof ArrayBuffer)return new Uint8Array(audio);
  if(ArrayBuffer.isView(audio))return new Uint8Array(audio.buffer,audio.byteOffset,audio.byteLength);
  if(typeof audio==="string"){
    const encoded=audio.replace(/^data:audio[^;]*;base64,/i,"");
    const binary=atob(encoded),bytes=new Uint8Array(binary.length);
    for(let i=0;i<binary.length;i++)bytes[i]=binary.charCodeAt(i);
    return bytes;
  }
  return new Uint8Array();
}

function encodeBase64(bytes) {
  let binary="";
  for(let offset=0;offset<bytes.length;offset+=0x8000)
    binary+=String.fromCharCode(...bytes.subarray(offset,Math.min(offset+0x8000,bytes.length)));
  return btoa(binary);
}

export async function onRequestGet({env}) {
  return json({
    ok:true,
    policy:{billing:"workers-ai-free-allocation-only-no-paid-fallback",fallbackPolicy:"speechify-free-only-no-paid-fallback",paidFallback:false,model:IMAGE_MODEL,speechProvider:SPEECH_PROVIDER,speechModel:SPEECHIFY_MODEL,speechLanguage:SPEECHIFY_LANGUAGE,speechMonthlyAppCapCharacters:450000,speechBatchMaxCharacters:MAX_SPEECH_BATCH_CHARS,speechRequestMaxCharacters:MAX_SPEECH_TEXT,speechFreeTier:"Speechify Free: 500,000 characters/month; app stops at 450,000",videoMode:"2d-local-only",neuralVideo:false,gpuVideo:false},
    diagnostics:{AI:Boolean(env.AI),SPEECHIFY_API_KEY:Boolean(env.SPEECHIFY_API_KEY),SUPABASE_URL:Boolean(env.SUPABASE_URL),SUPABASE_ANON_KEY:Boolean(env.SUPABASE_ANON_KEY)}
  });
}

function strengthenPrompt(value) {
  const prompt=value.trim();
  const asksCar=/\b(auto|autom[oó]vil|coche|carro|veh[ií]culo|sports car|race car)\b/i.test(prompt);
  const asksMotorcycle=/\b(moto|motocicleta|motorcycle|motorbike)\b/i.test(prompt);
  const guard=asksCar&&!asksMotorcycle
    ?" REQUIRED SUBJECT: a clearly visible FOUR-WHEELED AUTOMOBILE. Do not substitute a motorcycle, bicycle, scooter, or any two-wheeled vehicle."
    :asksMotorcycle
      ?" REQUIRED SUBJECT: a motorcycle, because the prompt explicitly requests one."
      :"Follow the requested subject and objects literally; do not invent or substitute the main subject.";
  const suffix="\n\nCinematic still frame, realistic materials and anatomy, coherent lighting, detailed environment, 16:9 composition. "+guard+" No collage, no split panels, no captions, no watermark.";
  // FLUX.1 schnell rejects prompts longer than 2,048 characters.
  // Reserve room for the continuity/subject instructions before calling Workers AI.
  return prompt.slice(0,Math.max(0,2048-suffix.length))+suffix;
}

function quotaError(error) {
  const message=String(error?.message||error||"");
  return /quota|limit|neuron|daily|exceed|capacity|rate.?limit/i.test(message);
}

async function userAuth(request, env) {
  const auth=request.headers.get("authorization")||"";
  const token=auth.startsWith("Bearer ")?auth.slice(7):"";
  if(!token) return {error:json({ok:false,error:"unauthorized",message:"Inicia sesión para utilizar los servicios del estudio."},401)};
  if(!env.SUPABASE_URL||!env.SUPABASE_ANON_KEY) return {error:json({ok:false,error:"supabase_server_config_missing",message:"Falta la configuración de Supabase en Cloudflare."},503)};
  const base=env.SUPABASE_URL.replace(/\/$/,"");
  const verified=await fetch(base+"/auth/v1/user",{headers:{apikey:env.SUPABASE_ANON_KEY,authorization:"Bearer "+token}});
  if(!verified.ok) return {error:json({ok:false,error:"invalid_session",message:"Tu sesión no es válida. Vuelve a iniciar sesión."},401)};
  return {base,token,user:await verified.json(),key:env.SUPABASE_ANON_KEY};
}
async function reserveFreeAiQuota(auth,kind) {
  const response=await fetch(auth.base+"/rest/v1/rpc/reserve_vsa_ai_quota",{
    method:"POST",
    headers:{apikey:auth.key,authorization:"Bearer "+auth.token,"content-type":"application/json"},
    body:JSON.stringify({p_kind:kind})
  });
  const result=await response.json().catch(()=>0);
  if(!response.ok)throw new Error("No se pudo comprobar el cupo gratuito de IA. Aplica la migración 202611230003_free_ai_quota.sql. "+JSON.stringify(result).slice(0,300));
  return Number(result)||0;
}


async function reserveSpeechifyCharacters(auth,characters){
  const response=await fetch(auth.base+"/rest/v1/rpc/reserve_vsa_speechify_characters",{method:"POST",headers:{apikey:auth.key,authorization:"Bearer "+auth.token,"content-type":"application/json"},body:JSON.stringify({p_characters:characters})});
  const result=await response.json().catch(()=>0);
  if(!response.ok)throw new Error("No se pudo reservar el cupo mensual de Speechify. Aplica la migración 202611270002_speechify_monthly_quota.sql. "+JSON.stringify(result).slice(0,250));
  return Number(result)||0;
}
async function listSpeechifyVoices(env){
  if(!env.SPEECHIFY_API_KEY)throw new Error("Falta SPEECHIFY_API_KEY en los secretos de Cloudflare Pages.");
  const voices=[];let cursor=null;
  for(let page=0;page<10;page++){
    if(page)await new Promise(resolve=>setTimeout(resolve,1100));
    const url=new URL("https://api.speechify.ai/v1/voices");
    url.searchParams.set("locale",SPEECHIFY_LANGUAGE);url.searchParams.set("model",SPEECHIFY_MODEL);url.searchParams.set("limit","200");
    if(cursor)url.searchParams.set("cursor",cursor);
    const response=await fetch(url.toString(),{headers:{authorization:"Bearer "+env.SPEECHIFY_API_KEY,accept:"application/json"}});
    const payload=await response.json().catch(()=>({}));
    if(!response.ok)throw new Error("Speechify no pudo consultar el catálogo (HTTP "+response.status+"): "+String(payload?.error?.message||payload?.message||"Error de catálogo").slice(0,240));
    for(const voice of Array.isArray(payload.voices)?payload.voices:[]){
      const model=(voice.models||[]).find(item=>item.name===SPEECHIFY_MODEL);
      const spanish=(model?.languages||[]).find(item=>String(item.locale||"").toLowerCase()==="es-mx");
      if(spanish)voices.push({id:String(voice.id),display_name:String(voice.display_name||voice.id),gender:voice.gender||"not_specified",locale:spanish.locale,preview_audio:spanish.preview_audio||null,type:voice.type||"shared"});
    }
    if(!payload.has_more||!payload.next_cursor)break;
    cursor=payload.next_cursor;
  }
  return voices;
}
async function synthesizeSpeechify(text,voice,env){
  if(!env.SPEECHIFY_API_KEY)throw new Error("Falta SPEECHIFY_API_KEY en los secretos de Cloudflare Pages.");
  const response=await fetch("https://api.speechify.ai/v1/audio/stream",{method:"POST",headers:{authorization:"Bearer "+env.SPEECHIFY_API_KEY,"content-type":"application/json",accept:"audio/mpeg"},body:JSON.stringify({input:text,voice_id:voice,model:SPEECHIFY_MODEL,language:SPEECHIFY_LANGUAGE})});
  if(!response.ok){const payload=await response.json().catch(()=>({}));throw new Error("Speechify respondió HTTP "+response.status+": "+String(payload?.error?.message||payload?.message||"Error de síntesis").slice(0,350));}
  const bytes=new Uint8Array(await response.arrayBuffer());if(!bytes.length)throw new Error("Speechify devolvió un audio vacío.");return bytes;
}

export async function onRequestPost({request,env}) {
  try {
    if(!env.SUPABASE_URL||!env.SUPABASE_ANON_KEY)
      return json({ok:false,error:"supabase_server_config_missing",message:"Falta la configuración de Supabase en Cloudflare."},503);

    const auth=request.headers.get("authorization")||"";
    const token=auth.startsWith("Bearer ")?auth.slice(7):"";
    if(!token) return json({ok:false,error:"unauthorized",message:"Inicia sesión para generar imágenes."},401);

    const base=env.SUPABASE_URL.replace(/\/$/,"");
    const verified=await fetch(base+"/auth/v1/user",{
      headers:{apikey:env.SUPABASE_ANON_KEY,authorization:"Bearer "+token}
    });
    if(!verified.ok) return json({ok:false,error:"invalid_session",message:"Tu sesión no es válida. Vuelve a iniciar sesión."},401);

    const body=await request.json().catch(()=>null);
    if(!body||typeof body!=="object")
      return json({ok:false,error:"invalid_json",message:"El cuerpo debe ser JSON válido."},400);
    if(typeof body.action!=="string")
      return json({ok:false,error:"neural_video_disabled",message:"La cola antigua de trabajos de video fue retirada. VIDEO STUDIO AI produce exclusivamente películas 2D con su motor local."},410);


    if(body.action==="interpret_story"){
      const semanticAuth=await userAuth(request,env);if(semanticAuth.error)return semanticAuth.error;
      const story=typeof body.story==="string"?body.story.trim():"";
      if(story.length<30||story.length>24000)
        return json({ok:false,error:"invalid_story",message:"El guion debe contener entre 30 y 24,000 caracteres."},400);
      if(!env.AI?.run)
        return json({ok:false,error:"semantic_interpreter_unavailable",message:"El binding gratuito Workers AI (AI) no está disponible. No se usará un analizador antiguo ni un proveedor alternativo."},503);
      let reserved=0;
      try{reserved=await reserveFreeAiQuota(semanticAuth,"interpret");}
      catch(error){return json({ok:false,error:"semantic_quota_check_failed",message:"No se pudo verificar el cupo gratuito del intérprete. Aplica la migración 202611300001_semantic_interpreter_quota.sql. "+String(error.message||error).slice(0,180)},503);}
      if(!reserved)
        return json({ok:false,error:"semantic_daily_quota_exhausted",message:"Se alcanzó el límite preventivo diario del intérprete semántico. No se llamará a otro proveedor ni se generará ningún cargo."},429);
      const systemPrompt=[
        "Eres un intérprete semántico de guiones audiovisuales. Analiza la historia completa y devuelve EXCLUSIVAMENTE JSON válido, sin Markdown ni comentarios.",
        `Contrato: {"globalInstructions":string,"characters":[{"name":string,"description":string,"kind":string}],"scenes":[{"title":string,"description":string,"durationSeconds":number|null,"types":[string],"mood":string,"characters":[string],"actions":[{"actor":string,"verb":string,"target":string,"manner":string,"start":string,"end":string}],"shots":[{"number":string,"title":string,"description":string,"durationSeconds":number|null,"dialogues":[{"character":string,"text":string}],"actions":[{"actor":string,"verb":string,"target":string,"manner":string}]}]}]}.`,
        "Identifica actores, pacientes/objetos, verbos, objetivos, maneras y orden temporal; distingue acciones simultáneas y consecutivas. No confundas quien habla con quien realiza la acción.",
        "Incluye cualquier entidad: humanos, animales, frutas, alimentos, vehículos, plantas, herramientas, utensilios, robots, criaturas, objetos y elencos mixtos. No limites las categorías a un catálogo cerrado.",
        "No inventes diálogos. Copia literalmente todas las intervenciones existentes, sin corregir, resumir, traducir ni reescribir ni una palabra. Si no hay diálogo explícito, deja la lista vacía.",
        "No inventes personajes, lugares, objetos, hechos, sonidos o acciones que no estén en el texto. Puedes inferir estructura de escena/toma, pero identifica como desconocido lo que el texto no especifique.",
        "Conserva instrucciones entre paréntesis en la descripción de escena o toma. No agregues música ni efectos no solicitados.",
        "Divide por cambios reales de lugar, tiempo, acción o punto de vista. Usa tomas cuando cambie la acción o el encuadre. No generes más de 80 escenas ni 30 tomas por escena.",
        "Si no hay encabezados de escena, crea escenas lógicas a partir de los cambios narrativos. Si no se conoce duración, usa null; no inventes duración."
      ].join(" ");
      try{
        const output=await env.AI.run("@cf/google/gemma-4-26b-a4b-it",{
          messages:[
            {role:"system",content:systemPrompt},
            {role:"user",content:"Interpreta este guion en español. Conserva exactamente los diálogos:\\n\\n"+story}
          ],
          max_completion_tokens:7000,temperature:0.1,
          response_format:{type:"json_object"},
          chat_template_kwargs:{enable_thinking:false}
        });
        // Workers AI model responses can include explanatory text or fenced JSON.
        // Extract one balanced object instead of relying on the last brace in the response.
        const rawCandidates=[
          output?.response,output?.output_text,output?.result?.response,
          output?.result?.output_text,output?.choices?.[0]?.message?.content
        ];
        const raw=rawCandidates.find(value=>typeof value==="string"&&value.trim())||"";
        const first=raw.indexOf("{");
        let last=-1,depth=0,inString=false,escaped=false;
        for(let i=first;i<raw.length;i++){
          const ch=raw[i];
          if(inString){
            if(escaped)escaped=false;
            else if(ch==="\\\\")escaped=true;
            else if(ch==='"')inString=false;
            continue;
          }
          if(ch==='"'){inString=true;continue;}
          if(ch==="{")depth++;
          else if(ch==="}"&&--depth===0){last=i;break;}
        }
        if(first<0||last<=first){
          const keys=output&&typeof output==="object"?Object.keys(output).join(","):"sin objeto de respuesta";
          throw new Error("Workers AI no devolvió JSON completo (campos: "+keys+"; respuesta: "+raw.slice(0,180)+").");
        }
        const plan=JSON.parse(raw.slice(first,last+1));
        if(!Array.isArray(plan.scenes)||!plan.scenes.length||plan.scenes.length>80)
          throw new Error("La estructura semántica no contiene escenas válidas.");
        return json({ok:true,plan,model:"@cf/google/gemma-4-26b-a4b-it",billing:"cloudflare-workers-ai-free-allocation-only",reservedInterpretations:reserved});
      }catch(error){
        return json({ok:false,error:"semantic_interpretation_failed",message:"El intérprete no pudo construir una estructura semántica válida: "+String(error?.message||error).slice(0,220)+". No se modificaron los diálogos ni se activó un proveedor alternativo."},502);
      }
    }
    if(body.action==="list_speechify_voices"){
      const speechAuth=await userAuth(request,env);if(speechAuth.error)return speechAuth.error;
      if(!env.SPEECHIFY_API_KEY)return json({ok:false,error:"speechify_not_configured",message:"Configura SPEECHIFY_API_KEY como secreto de producción en Cloudflare Pages."},503);
      const voices=await listSpeechifyVoices(env);
      return json({ok:true,voices,model:SPEECHIFY_MODEL,language:SPEECHIFY_LANGUAGE,previewOnly:true});
    }
    if(body.action==="generate_speech_batch"||body.action==="generate_speechify_speech_batch"){
      const speechAuth=await userAuth(request,env);if(speechAuth.error)return speechAuth.error;
      if(!env.SPEECHIFY_API_KEY)return json({ok:false,error:"speechify_not_configured",message:"Configura SPEECHIFY_API_KEY como secreto de producción en Cloudflare Pages."},503);
      const rows=Array.isArray(body.dialogues)?body.dialogues:[];
      if(!rows.length||rows.length>15)return json({ok:false,error:"invalid_speech_batch",message:"Cada lote admite entre 1 y 15 intervenciones. La aplicación divide automáticamente los lotes mayores."},400);
      const dialogues=rows.map((row,index)=>({index:Number.isInteger(Number(row?.index))?Number(row.index):index,segmentId:String(row?.segmentId??"").slice(0,80),text:typeof row?.text==="string"?row.text.trim():"",voice:typeof (row?.voice??row?.speaker)==="string"?String(row.voice??row.speaker).trim():""}));
      const totalCharacters=dialogues.reduce((sum,row)=>sum+Array.from(row.text).length,0);
      if(dialogues.some(row=>!row.text||Array.from(row.text).length>MAX_SPEECH_TEXT||!/^[a-z0-9_-]{1,100}$/i.test(row.voice)))return json({ok:false,error:"invalid_speech_batch_item",message:"Cada intervención debe tener texto y un identificador de voz válido; el máximo es 20,000 caracteres por solicitud."},400);
      if(totalCharacters>MAX_SPEECH_BATCH_CHARS)return json({ok:false,error:"speech_batch_too_large",message:"El lote supera 21,000 caracteres. Divide la narración en partes."},413);
      const reserved=await reserveSpeechifyCharacters(speechAuth,totalCharacters);
      if(!reserved)return json({ok:false,error:"speechify_monthly_free_quota_exhausted",message:"Se alcanzó el tope preventivo de 450,000 caracteres de Speechify. La generación se detuvo sin recurrir a servicios de pago."},429);
      const audio=[];
      for(let i=0;i<dialogues.length;i++){
        if(i)await new Promise(resolve=>setTimeout(resolve,1100));
        const item=dialogues[i],bytes=await synthesizeSpeechify(item.text,item.voice,env);
        audio.push({segmentId:item.segmentId,index:item.index,audio:encodeBase64(bytes),voice:item.voice});
      }
      return json({ok:true,audio,characters:totalCharacters,reservedCharacters:totalCharacters,requestCount:audio.length,model:SPEECHIFY_MODEL,language:SPEECHIFY_LANGUAGE,billing:"speechify-free-only"});
    }
    if(body.action==="generate_speech"||body.action==="generate_speechify_speech"){
      const speechAuth=await userAuth(request,env);if(speechAuth.error)return speechAuth.error;
      if(!env.SPEECHIFY_API_KEY)return json({ok:false,error:"speechify_not_configured",message:"Configura SPEECHIFY_API_KEY como secreto de producción en Cloudflare Pages."},503);
      const text=typeof body.text==="string"?body.text.trim():"";
      const voice=String(body.voice_id??body.voice??body.speaker??"").trim();
      const characters=Array.from(text).length;
      if(!text||characters>MAX_SPEECH_TEXT)return json({ok:false,error:"invalid_speech_text",message:"Cada solicitud admite entre 1 y 20,000 caracteres. Los textos de hasta 21,000 caracteres se dividen automáticamente en fragmentos."},400);
      if(!/^[a-z0-9_-]{1,100}$/i.test(voice))return json({ok:false,error:"invalid_speaker",message:"Selecciona una voz del catálogo mexicano de Speechify."},400);
      const reserved=await reserveSpeechifyCharacters(speechAuth,characters);
      if(!reserved)return json({ok:false,error:"speechify_monthly_free_quota_exhausted",message:"Se alcanzó el tope preventivo de 450,000 caracteres de Speechify. No se recurrió a servicios de pago."},429);
      const bytes=await synthesizeSpeechify(text,voice,env);
      return new Response(bytes,{status:200,headers:{"content-type":"audio/mpeg","cache-control":"no-store","x-vsa-model":SPEECHIFY_MODEL,"x-vsa-language":SPEECHIFY_LANGUAGE,"x-vsa-billing":"speechify-free-only"}});
    }
    if(body.action!=="generate_image")
      return json({ok:false,error:"invalid_action",message:"La acción solicitada no está disponible."},400);
    const prompt=typeof body.prompt==="string"?body.prompt.trim():"";
    if(prompt.length<8||prompt.length>MAX_PROMPT)
      return json({ok:false,error:"invalid_prompt",message:"El prompt debe tener entre 8 y 3,000 caracteres."},400);

    const imageAuth=await userAuth(request,env);
    if(imageAuth.error)return imageAuth.error;
    const projectId=typeof body.projectId==="string"?body.projectId:"";
    if(!projectId)return json({ok:false,error:"project_required",message:"La generación de fotogramas debe estar vinculada a un proyecto."},400);
    const projectCheck=await fetch(imageAuth.base+"/rest/v1/projects?select=id&id=eq."+encodeURIComponent(projectId)+"&user_id=eq."+encodeURIComponent(imageAuth.user.id),{
      headers:{apikey:imageAuth.key,authorization:"Bearer "+imageAuth.token}
    });
    const ownedProjects=await projectCheck.json().catch(()=>[]);
    if(!projectCheck.ok||!Array.isArray(ownedProjects)||!ownedProjects.length)
      return json({ok:false,error:"project_not_owned",message:"El proyecto de referencia no pertenece a tu cuenta."},403);
    if(!env.AI) return json({ok:false,error:"ai_binding_missing",message:"Falta el binding Workers AI llamado AI. No se activará ningún proveedor de pago."},503);
    const referenceImages=Array.isArray(body.referenceImages)?body.referenceImages.slice(0,4):[];
    const referenceAssetIds=Array.isArray(body.referenceAssetIds)?body.referenceAssetIds.slice(0,4).map(String):[];
    if(Array.isArray(body.referenceImages)&&body.referenceImages.length>4)
      return json({ok:false,error:"too_many_references",message:"Se admiten hasta cuatro referencias visuales por fotograma."},400);
    if(referenceImages.length!==referenceAssetIds.length)
      return json({ok:false,error:"invalid_reference_pair",message:"Cada referencia visual debe incluir su archivo y el identificador del recurso guardado."},400);
    if(referenceAssetIds.length){
      const assetCheck=await fetch(imageAuth.base+"/rest/v1/project_assets?select=id,mime_type&project_id=eq."+encodeURIComponent(projectId)+"&user_id=eq."+encodeURIComponent(imageAuth.user.id),{
        headers:{apikey:imageAuth.key,authorization:"Bearer "+imageAuth.token}
      });
      const projectAssets=await assetCheck.json().catch(()=>[]);
      const ownedVisualAssets=new Map((Array.isArray(projectAssets)?projectAssets:[])
        .filter(asset=>String(asset.mime_type||"").startsWith("image/")||String(asset.mime_type||"").startsWith("video/"))
        .map(asset=>[String(asset.id),asset]));
      if(!assetCheck.ok||referenceAssetIds.some(id=>!ownedVisualAssets.has(id)))
        return json({ok:false,error:"reference_asset_not_owned",message:"Una referencia no pertenece a los recursos visuales guardados en este proyecto."},403);
    }
    const imageQuota=await reserveFreeAiQuota(imageAuth,"image");
    if(!imageQuota)return json({ok:false,error:"free_quota_exhausted",message:"Se alcanzó el límite interno gratuito de 30 imágenes por día. Los fotogramas ya guardados se conservan y podrás continuar después del reinicio del cupo. No se intentó usar un servicio de pago."},429);
    // Text-to-image works without an uploaded reference. Image-to-image uses only
    // references verified as assets owned by this user and project.
    let result;
    if(referenceImages.length){
      const form=new FormData();
      form.set("prompt",strengthenPrompt(prompt));
      form.set("width","1024");
      form.set("height","576");
      for(let index=0;index<referenceImages.length;index++){
        const encoded=String(referenceImages[index]||"").replace(/^data:image\/[^;]+;base64,/i,"");
        if(!encoded||encoded.length>900000||!/^[A-Za-z0-9+/=]+$/.test(encoded))
          return json({ok:false,error:"invalid_reference_image",message:"Una referencia visual está vacía o supera el tamaño permitido."},400);
        const binary=atob(encoded);
        const bytes=new Uint8Array(binary.length);
        for(let offset=0;offset<binary.length;offset++)bytes[offset]=binary.charCodeAt(offset);
        form.set("input_image_"+index,new Blob([bytes],{type:"image/jpeg"}),"reference_"+index+".jpg");
      }
      const multipartRequest=new Request("https://video-studio-ai.invalid/flux-reference-generation",{method:"POST",body:form});
      const multipartType=multipartRequest.headers.get("content-type");
      result=await env.AI.run(IMAGE_MODEL,{multipart:{body:multipartRequest.body,contentType:multipartType}});
    }else{
      // FLUX.2 Klein 4B accepts multipart input only, including text-to-image.
      // Sending a plain JSON object here is rejected by Workers AI and leaves
      // the image button apparently doing nothing.
      const form=new FormData();
      form.set("prompt",strengthenPrompt(prompt));
      form.set("width","1024");
      form.set("height","576");
      const multipartRequest=new Request("https://video-studio-ai.invalid/flux-text-generation",{
        method:"POST",
        body:form
      });
      result=await env.AI.run(IMAGE_MODEL,{
        multipart:{
          body:multipartRequest.body,
          contentType:multipartRequest.headers.get("content-type")
        }
      });
    }
    if(!result||typeof result.image!=="string"||!result.image.length)
      return json({ok:false,error:"empty_model_response",message:"El modelo no devolvió una imagen. No se realizó ningún cargo alternativo."},502);

    return json({ok:true,image:result.image,model:IMAGE_MODEL,billing:"workers-ai-free-allocation-with-daily-app-cap",reference_count:referenceImages.length});
  } catch(error) {
    const detail=String(error?.message||error||"Error desconocido").replace(/[\\r\\n]+/g," ").slice(0,900);
    const upstreamStatus=Number(error?.status||error?.statusCode||0)||null;
    console.error("VIDEO STUDIO AI Workers AI generation failed:",{status:upstreamStatus,message:detail});
    if(/Speechify respondió HTTP 429/i.test(detail))
      return json({ok:false,error:"speechify_rate_limited",message:"Speechify limitó temporalmente las solicitudes. Espera el tiempo indicado por el servicio y vuelve a intentarlo. No se activó ningún servicio de pago."},429);
    if(quotaError(error)||upstreamStatus===429||/5028|quota|daily limit|neurons exhausted/i.test(detail))
      return json({
        ok:false,error:"free_quota_exhausted",
        message:"Se alcanzó el límite gratuito disponible de Workers AI. La generación quedó detenida; no se intentó usar un servicio de pago. Detalle: "+detail
      },429);
    return json({
      ok:false,error:"generation_failed",
      message:"Workers AI no pudo generar el fotograma. No se activó ningún proveedor de pago. Detalle técnico: "+detail,
      details:{upstreamStatus}
    },502);
  }
}