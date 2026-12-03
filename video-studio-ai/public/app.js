(() => {
  const $ = (id) => document.getElementById(id);
  let supabaseClient = null;
  let projects = [];

  const message = (id, text, error=false) => {
    const el = $(id);
    if (!el) return;
    el.textContent = text;
    el.style.color = error ? "var(--danger, #ffaaa3)" : "var(--gold-bright, #f0cf8a)";
  };
  const credentials = () => ({
    url: $("supabase-url").value.trim(),
    key: $("supabase-key").value.trim()
  });
  function validateCredentials(url,key) {
    if (!url || !key) throw new Error("Introduce el Project URL y la Publishable key de Supabase.");
    // Supabase sends the public key in the HTTP apikey header. Header values
    // must be ASCII here; Unicode/zero-width characters trigger the browser's
    // "String contains non ISO-8859-1 code point" RequestInit error.
    if (!key.split("").every(character => character.charCodeAt(0) >= 33 && character.charCodeAt(0) <= 126)) {
      throw new Error("La Publishable key contiene espacios internos o caracteres invisibles/no ASCII. Elimina ese valor del campo y pega la clave pública exacta de Supabase (sin comillas ni saltos de línea).");
    }
    if (Array.from(url).some(character => { const code=character.codePointAt(0); return code <= 32 || code > 126; })) {
      throw new Error("El Project URL contiene espacios o caracteres no válidos. Debe ser una URL HTTPS de Supabase.");
    }
    let parsed;
    try { parsed = new URL(url); } catch { throw new Error("El Project URL no tiene un formato válido."); }
    if (parsed.protocol !== "https:" || parsed.username || parsed.password || parsed.search || parsed.hash) {
      throw new Error("El Project URL debe ser una dirección HTTPS válida, sin usuario, contraseña, parámetros ni fragmentos.");
    }
  }
  function connect() {
    const {url,key} = credentials();
    validateCredentials(url,key);
    if (!window.supabase?.createClient) throw new Error("No se pudo cargar la biblioteca de Supabase. Revisa tu conexión a internet.");
    supabaseClient = window.supabase.createClient(url,key);
    localStorage.setItem("vsa_url",url);
    localStorage.setItem("vsa_key",key);
    return supabaseClient;
  }
  function client() { if (!supabaseClient) connect(); return supabaseClient; }
  window.VSASupabaseClient = client;
  window.VSAGetSessionToken = async () => {
    const {data,error}=await client().auth.getSession();
    if(error) throw error;
    const token=data?.session?.access_token;
    if(!token) throw new Error("Tu sesión expiró. Vuelve a iniciar sesión para generar voces.");
    return token;
  };

  async function auth(action) {
    try {
      const sb = client(), email=$("email").value.trim(), password=$("password").value;
      if (!email || !password) throw new Error("Escribe tu correo y contraseña.");
      const result = action === "signup"
        ? await sb.auth.signUp({email,password})
        : await sb.auth.signInWithPassword({email,password});
      if (result.error) throw result.error;
      if (action === "signup" && !result.data.session) {
        message("auth-message","Cuenta creada. Revisa tu correo para confirmar el registro.");
        return;
      }
      message("auth-message","Acceso correcto.");
      await showApp(result.data.user);
    } catch(e) { message("auth-message",e.message,true); }
  }
  async function showApp(user) {
    $("auth-panel").classList.add("hidden");
    $("app-panel").classList.remove("hidden");
    $("user-label").textContent = user?.email || "";
    await loadProjects();
    try{await loadSpeechifyVoices();await generateVoicePreviews();}catch(error){message("voice-preview-message","No se pudo cargar el catálogo Speechify: "+error.message,true);}
  }
  async function loadProjects() {
    const root=$("projects-list");
    try {
      const {data,error}=await client().from("projects")
        .select("id,name,description,created_at").order("created_at",{ascending:false});
      if(error) throw error;
      projects=data||[];
      root.replaceChildren();
      $("asset-project").innerHTML='<option value="">Selecciona un proyecto</option>';
      $("generation-project").innerHTML='<option value="">Selecciona un proyecto</option>';
      if(!projects.length) root.innerHTML='<p class="muted">Todavía no tienes proyectos. Crea el primero.</p>';
      projects.forEach(p=>{
        const card=document.createElement("article"); card.className="project-card";
        const title=document.createElement("h4"); title.textContent=p.name;
        const desc=document.createElement("p"); desc.textContent=p.description||"Sin descripción";
        const date=document.createElement("small"); date.textContent=new Date(p.created_at).toLocaleDateString("es-MX");
        card.append(title,desc,date);
        const removeButton=document.createElement("button");
        removeButton.type="button";
        removeButton.className="danger-button";
        removeButton.textContent="Eliminar proyecto";
        removeButton.addEventListener("click",()=>deleteProject(p,removeButton));
        card.append(removeButton);
        root.append(card);
        [$("asset-project"),$("generation-project")].forEach(select=>{
          const opt=document.createElement("option"); opt.value=p.id; opt.textContent=p.name; select.append(opt);
        });
      });
      // A media-library failure must never prevent projects from appearing.
      try { await loadAssets(); }
      catch(assetError) { message("upload-message","No se pudieron cargar los archivos: "+formatSupabaseError(assetError),true); }
      return projects;
    } catch(e) {
      projects=[];
      root.replaceChildren();
      const note=document.createElement("p");
      note.className="message";
      note.textContent="No se pudo consultar public.projects: "+formatSupabaseError(e);
      root.append(note);
      message("project-message",note.textContent,true);
      return [];
    }
  }
  function formatSupabaseError(error) {
    if(!error) return "Error desconocido.";
    const parts=[error.message,error.code&&("Código "+error.code),error.details,error.hint].filter(Boolean);
    return parts.join(" · ")||String(error);
  }
  async function diagnoseConnection() {
    const button=$("diagnose-btn");
    if(button) { button.disabled=true; button.textContent="Diagnosticando…"; }
    try {
      const sb=client(), checks=[];
      const sessionResult=await sb.auth.getSession();
      if(sessionResult.error) throw sessionResult.error;
      const session=sessionResult.data?.session;
      checks.push(session?.user?.id?"Sesión Supabase: correcta":"Sesión Supabase: no encontrada");
      if(session?.user?.id) {
        const projectResult=await sb.from("projects").select("id").limit(1);
        checks.push(projectResult.error
          ?"Tabla projects: ERROR — "+formatSupabaseError(projectResult.error)
          :"Tabla projects: lectura correcta");
        const assetResult=await sb.from("project_assets").select("id").limit(1);
        checks.push(assetResult.error
          ?"Tabla project_assets: ERROR — "+formatSupabaseError(assetResult.error)
          :"Tabla project_assets: lectura correcta");
      }
      const apiResponse=await fetch("/api/jobs",{method:"GET",cache:"no-store",headers:{Accept:"application/json"}});
      const apiResult=await apiResponse.json().catch(()=>({}));
      checks.push(apiResponse.ok
        ?"Cloudflare API: responde"+(apiResult.diagnostics?" · AI="+(apiResult.diagnostics.AI?"sí":"no")+" · Speechify env="+(apiResult.diagnostics.SPEECHIFY_API_KEY?"sí":"no")+" · Supabase env="+(apiResult.diagnostics.SUPABASE_URL&&apiResult.diagnostics.SUPABASE_ANON_KEY?"sí":"no"):"")
        :"Cloudflare API: HTTP "+apiResponse.status+" — "+(apiResult.message||apiResult.error||"sin detalle"));
      message("project-message",checks.join(" | "),checks.some(item=>item.includes("ERROR")||item.includes("no encontrada")||item.includes("HTTP ")));
    } catch(error) {
      message("project-message","Diagnóstico detenido: "+formatSupabaseError(error),true);
    } finally {
      if(button) { button.disabled=false; button.textContent="Diagnóstico de conexión"; }
    }
  }
  async function loadAssets() {
    const root=$("assets-list");
    if(!root) return;
    root.replaceChildren();
    // Keep project labels available while rendering private library assets.
    const projectNames=new Map((projects||[]).map(project=>[String(project.id),String(project.name||"Proyecto")]));
    let {data,error}=await client().from("project_assets")
      .select("id,project_id,storage_path,file_name,mime_type,asset_type,storage_bucket,created_at")
      .order("created_at",{ascending:false});
    if(error&&/storage_bucket|column .*does not exist|schema cache/i.test(String(error.message||""))){
      const legacy=await client().from("project_assets")
        .select("id,project_id,storage_path,file_name,mime_type,asset_type,created_at")
        .order("created_at",{ascending:false});
      if(legacy.error)throw legacy.error;
      data=(legacy.data||[]).map(asset=>({...asset,storage_bucket:"video-assets"}));
      error=null;
      message("upload-message","La biblioteca conserva los archivos existentes. Para mostrar y administrar MP4 del render remoto, aplica la migración 202612020001_register_cpu_video_assets.sql.");
    }
    if(error) throw error;
    window.VSAAvailableAssets=[];
    if(!data?.length){
      const empty=document.createElement("p");
      empty.className="muted"; empty.textContent="Todavía no hay imágenes ni videos guardados.";
      root.append(empty);
      window.dispatchEvent(new CustomEvent("vsa-assets-loaded",{detail:{assets:[]}}));
      return;
    }
    for(const asset of data){
      const card=document.createElement("article"); card.className="project-card asset-card";
      const heading=document.createElement("h4");
      heading.textContent=(projectNames.get(asset.project_id)||"Proyecto")+" · "+asset.file_name;
      const meta=document.createElement("small");
      meta.textContent=(asset.asset_type||"image").toUpperCase()+" · "+new Date(asset.created_at).toLocaleString("es-MX");
      card.append(heading,meta);
      const bucket=asset.storage_bucket||"video-assets";
      const {data:signed,error:signedError}=await client().storage.from(bucket).createSignedUrl(asset.storage_path,3600);
      if(!signedError)window.VSAAvailableAssets.push({id:asset.id,projectId:asset.project_id,url:signed.signedUrl,storagePath:asset.storage_path,storageBucket:bucket,name:asset.file_name,type:asset.asset_type||"image",mime:asset.mime_type||""});
      if(signedError){
        const note=document.createElement("p"); note.className="muted"; note.textContent="No se pudo generar el enlace privado de este archivo."; card.append(note);
      } else if((asset.asset_type||"image")==="video" || (asset.mime_type||"").startsWith("video/")){
        const video=document.createElement("video"); video.controls=true; video.preload="metadata"; video.src=signed.signedUrl;
        video.style.cssText="display:block;width:100%;max-height:260px;border-radius:10px;margin-top:10px"; card.append(video);
      } else if((asset.mime_type||"").startsWith("audio/")||(asset.asset_type||"")==="audio") {
        const audio=document.createElement("audio");audio.controls=true;audio.preload="none";audio.src=signed.signedUrl;
        audio.style.cssText="display:block;width:100%;margin-top:10px";card.append(audio);
      } else {
        const image=document.createElement("img"); image.loading="lazy"; image.alt=asset.file_name; image.src=signed.signedUrl;
        image.style.cssText="display:block;width:100%;max-height:260px;object-fit:contain;border-radius:10px;margin-top:10px"; card.append(image);
      }
      const removeButton=document.createElement("button");
      removeButton.type="button";removeButton.className="danger-button";removeButton.textContent=(asset.asset_type||"image")==="video"?"Eliminar video":(asset.asset_type||"")==="audio"?"Eliminar audio":"Eliminar imagen";
      removeButton.addEventListener("click",()=>deleteAsset(asset,removeButton));
      card.append(removeButton);
      root.append(card);
    }
    window.dispatchEvent(new CustomEvent("vsa-assets-loaded",{detail:{assets:window.VSAAvailableAssets}}));
  }
  async function deleteAsset(asset,button) {
    if(!asset?.id||!asset?.storage_path) return;
    const kind=(asset.asset_type||"archivo").toLowerCase();
    if(!window.confirm("¿Eliminar definitivamente este "+kind+"? Esta acción no se puede deshacer.")) return;
    button.disabled=true;
    try {
      const bucket=asset.storage_bucket||"video-assets";
      const {error:storageError}=await client().storage.from(bucket).remove([asset.storage_path]);
      if(storageError) throw new Error("No se pudo eliminar el archivo del almacenamiento: "+storageError.message);
      const {error:rowError}=await client().from("project_assets").delete().eq("id",asset.id);
      if(rowError) throw new Error("El archivo se eliminó del almacenamiento, pero no se pudo borrar su registro: "+rowError.message);
      await loadAssets();
    } catch(error) {
      alert(error.message);
      button.disabled=false;
    }
  }
  async function createProject() {
    const button=$("create-project-btn");
    try {
      const name=$("project-name").value.trim();
      const description=$("project-description").value.trim();
      if(!name) throw new Error("Escribe el nombre del proyecto.");
      if(name.length>120) throw new Error("El nombre del proyecto no puede superar 120 caracteres.");
      button.disabled=true;
      message("project-message","Guardando el proyecto en tu biblioteca privada…");
      const sb=client();
      const {data:{user},error:userError}=await sb.auth.getUser();
      if(userError) throw userError;
      if(!user?.id) throw new Error("No hay una sesión válida. Vuelve a iniciar sesión.");

      // Current schema first; subsequent attempts cover known legacy schemas.
      const attempts=[
        {record:{name,description,user_id:user.id},columns:"id,name,description,created_at"},
        {record:{name,description,prompt:description||name,user_id:user.id},columns:"id,name,description,created_at"},
        {record:{name,prompt:description||name,user_id:user.id},columns:"id,name,created_at"},
        {record:{name,user_id:user.id},columns:"id,name,created_at"}
      ];
      let savedProject=null,lastError=null;
      for(const attempt of attempts){
        const result=await sb.from("projects").insert(attempt.record).select(attempt.columns).single();
        if(!result.error && result.data?.id){savedProject={...result.data,description:result.data.description??description};break;}
        if(!result.error) throw new Error("La base de datos no devolvió el proyecto guardado. Comprueba los permisos SELECT de public.projects.");
        lastError=result.error;
        const code=String(result.error.code||"");
        const detail=String(result.error.message||"");
        const legacyMismatch=["23502","42703","PGRST204"].includes(code)
          ||/column .*does not exist|could not find .*column|null value in column .*prompt|schema cache/i.test(detail);
        if(!legacyMismatch) throw new Error(formatSupabaseError(result.error));
      }
      if(!savedProject) throw new Error("No se pudo guardar el proyecto. "+formatSupabaseError(lastError));
      const refreshed=await loadProjects();
      if(!refreshed.some(project=>project.id===savedProject.id))
        throw new Error("El proyecto fue insertado, pero no apareció al volver a leer la biblioteca. Revisa las políticas SELECT de public.projects.");
      $("project-name").value="";
      $("project-description").value="";
      $("generation-project").value=savedProject.id;
      $("asset-project").value=savedProject.id;
      message("project-message","Proyecto creado, guardado y verificado en tu biblioteca.");
    } catch(error) {
      message("project-message","No se pudo crear el proyecto: "+formatSupabaseError(error),true);
    } finally {
      if(button) button.disabled=false;
    }
  }

  async function deleteProject(project,button) {
    if(!project?.id) return;
    const confirmed=window.confirm(
      '¿Eliminar definitivamente el proyecto "'+project.name+'"?\\n\\n' +
      "También se eliminarán sus imágenes, videos, planes y trabajos terminados. Esta acción no se puede deshacer."
    );
    if(!confirmed) return;
    if(button) button.disabled=true;
    message("project-message",'Preparando la eliminación de "'+project.name+'"…');
    try {
      const sb=client();
      const {data:{user},error:userError}=await sb.auth.getUser();
      if(userError) throw userError;
      if(!user?.id) throw new Error("La sesión expiró. Vuelve a iniciar sesión.");

      let [assetsResult,jobsResult]=await Promise.all([
        sb.from("project_assets").select("id,storage_path,storage_bucket").eq("project_id",project.id).eq("user_id",user.id),
        sb.from("video_jobs").select("id,status,output_path").eq("project_id",project.id).eq("user_id",user.id)
      ]);
      if(assetsResult.error&&/storage_bucket|column .*does not exist|schema cache/i.test(String(assetsResult.error.message||""))){
        assetsResult=await sb.from("project_assets").select("id,storage_path").eq("project_id",project.id).eq("user_id",user.id);
        if(!assetsResult.error)assetsResult.data=(assetsResult.data||[]).map(asset=>({...asset,storage_bucket:"video-assets"}));
      }
      if(assetsResult.error) throw new Error("No se pudieron consultar los archivos del proyecto: "+formatSupabaseError(assetsResult.error));
      if(jobsResult.error) throw new Error("No se pudieron consultar los trabajos del proyecto: "+formatSupabaseError(jobsResult.error));

      const activeStatuses=new Set(["queued","processing","assembling","cancelling"]);
      const activeJobs=(jobsResult.data||[]).filter(job=>activeStatuses.has(job.status));
      if(activeJobs.length)
        throw new Error("Este proyecto tiene "+activeJobs.length+" trabajo(s) de video en espera o en proceso. Cancélalos y espera a que terminen antes de eliminar el proyecto.");

      const assetPathsByBucket=new Map();
      const indexedRenderPaths=new Set();
      for(const asset of assetsResult.data||[]){
        const bucket=asset.storage_bucket||"video-assets";
        if(!asset.storage_path)continue;
        if(!assetPathsByBucket.has(bucket))assetPathsByBucket.set(bucket,[]);
        assetPathsByBucket.get(bucket).push(asset.storage_path);
        if(bucket==="video-renders")indexedRenderPaths.add(asset.storage_path);
      }
      const renderPaths=new Set((jobsResult.data||[]).map(job=>job.output_path).filter(path=>path&&!indexedRenderPaths.has(path)));
      const collectNestedObjects=async(bucketName,rootFolder,onFile)=>{
        const storage=sb.storage.from(bucketName),pendingFolders=[rootFolder];
        while(pendingFolders.length){
          const folder=pendingFolders.pop();
          for(let offset=0;;offset+=1000){
            const {data:entries,error:listError}=await storage.list(folder,{limit:1000,offset});
            if(listError)throw new Error("No se pudieron enumerar todos los archivos de "+bucketName+": "+formatSupabaseError(listError));
            const rows=entries||[];
            for(const entry of rows){
              const objectPath=folder+"/"+entry.name;
              if(entry.id||entry.metadata)onFile(objectPath);
              else pendingFolders.push(objectPath);
            }
            if(rows.length<1000)break;
          }
        }
      };
      // Include unindexed Speechify voice files, user uploads and CPU renders.
      await collectNestedObjects("video-assets",user.id+"/"+project.id,path=>{
        if(!assetPathsByBucket.has("video-assets"))assetPathsByBucket.set("video-assets",[]);
        assetPathsByBucket.get("video-assets").push(path);
      });
      await collectNestedObjects("video-renders",user.id+"/"+project.id,path=>{
        if(!indexedRenderPaths.has(path))renderPaths.add(path);
      });
      // Legacy video jobs used a user/job folder rather than a project folder.
      for(const job of jobsResult.data||[])
        await collectNestedObjects("video-renders",user.id+"/"+job.id,path=>renderPaths.add(path));
      const removeInBatches=async(bucket,paths)=>{
        const unique=[...new Set(paths)];
        for(let offset=0;offset<unique.length;offset+=100){
          const batch=unique.slice(offset,offset+100);
          const {error}=await sb.storage.from(bucket).remove(batch);
          if(error) throw new Error("No se pudieron eliminar todos los archivos de "+bucket+": "+formatSupabaseError(error));
        }
      };
      for(const [bucket,paths] of assetPathsByBucket)await removeInBatches(bucket,paths);
      await removeInBatches("video-renders",[...renderPaths]);

      const jobsDelete=await sb.from("video_jobs").delete()
        .eq("project_id",project.id).eq("user_id",user.id).select("id");
      if(jobsDelete.error) throw new Error("No se pudieron eliminar los trabajos vinculados: "+formatSupabaseError(jobsDelete.error));

      const manifestsDelete=await sb.from("production_manifests").delete()
        .eq("project_id",project.id).eq("user_id",user.id).select("id");
      if(manifestsDelete.error) throw new Error("No se pudieron eliminar los planes de producción: "+formatSupabaseError(manifestsDelete.error));

      const assetsDelete=await sb.from("project_assets").delete()
        .eq("project_id",project.id).eq("user_id",user.id).select("id");
      if(assetsDelete.error) throw new Error("No se pudieron eliminar los registros de archivos: "+formatSupabaseError(assetsDelete.error));

      const projectDelete=await sb.from("projects").delete()
        .eq("id",project.id).eq("user_id",user.id).select("id").single();
      if(projectDelete.error) throw new Error("Supabase no permitió eliminar el proyecto: "+formatSupabaseError(projectDelete.error));
      if(!projectDelete.data?.id) throw new Error("No se confirmó la eliminación del proyecto.");

      await loadProjects();
      message("project-message",'Proyecto "'+project.name+'" y sus archivos vinculados eliminados correctamente.');
    } catch(error) {
      message("project-message","No se pudo completar la eliminación: "+formatSupabaseError(error),true);
      try { await loadProjects(); } catch(_) {}
    } finally {
      if(button) button.disabled=false;
    }
  }

  async function uploadAsset() {
    try {
      const file=$("asset-file").files[0], projectId=$("asset-project").value;
      if(!file || !projectId) throw new Error("Selecciona una imagen o video y un proyecto.");
      const assetType=file.type.startsWith("video/")?"video":file.type.startsWith("image/")?"image":null;
      if(!assetType) throw new Error("Solo puedes subir imágenes o videos.");
      const {data:{user}}=await client().auth.getUser();
      const safeName=file.name.replace(/[^a-zA-Z0-9._-]/g,"_");
      const path=`${user.id}/${projectId}/${Date.now()}-${safeName}`;
      const {error:uploadError}=await client().storage.from("video-assets").upload(path,file,{upsert:false});
      if(uploadError) throw uploadError;
      const {error:dbError}=await client().from("project_assets").insert({project_id:projectId,user_id:user.id,storage_path:path,file_name:file.name,mime_type:file.type,asset_type:assetType});
      if(dbError){ await client().storage.from("video-assets").remove([path]); throw dbError; }
      message("upload-message",(assetType==="video"?"Video":"Imagen")+" guardado en tu almacenamiento privado.");
      $("asset-file").value="";
      await loadAssets();
    } catch(e) { message("upload-message",e.message,true); }
  }

  async function generateImage() {
    const button=$("generate-image-btn");
    try {
      const prompt=$("generation-prompt").value.trim();
      const projectId=$("generation-project").value;
      if(!projectId) throw new Error("Primero selecciona el proyecto donde guardar la imagen.");
      if(prompt.length<8) throw new Error("Describe la imagen con al menos 8 caracteres.");
      if(prompt.length>1800) throw new Error("El texto es demasiado largo. Usa máximo 1,800 caracteres.");

      button.disabled=true;
      button.textContent="Generando imagen...";
      message("generation-message","Generación gratuita con FLUX. No se utilizará ningún proveedor de pago.");
      const sb=client();
      const {data:{session},error:sessionError}=await sb.auth.getSession();
      if(sessionError) throw sessionError;
      if(!session?.access_token) throw new Error("Tu sesión expiró. Cierra sesión e inicia nuevamente.");

      const response=await fetch("/api/jobs",{
        method:"POST",
        headers:{
          "content-type":"application/json",
          "authorization":`Bearer ${session.access_token}`
        },
        body:JSON.stringify({action:"generate_image",projectId,prompt:window.VSASceneEngine?.buildImagePrompt({title:"Imagen solicitada",description:prompt})||prompt})
      });
      const result=await response.json().catch(()=>({}));
      if(!response.ok || !result.ok) throw new Error(result.message||(result.error==="free_quota_exhausted"?"Se agotó la cuota gratuita diaria.":"No se pudo generar la imagen."));

      const dataUrl=`data:image/png;base64,${result.image}`;
      $("generation-preview").src=dataUrl;
      $("generation-preview-wrap").classList.remove("hidden");

      const binary=atob(result.image);
      const bytes=new Uint8Array(binary.length);
      for(let i=0;i<binary.length;i++) bytes[i]=binary.charCodeAt(i);
      const blob=new Blob([bytes],{type:"image/png"});
      const {data:{user},error:userError}=await sb.auth.getUser();
      if(userError) throw userError;
      const path=`${user.id}/${projectId}/generated-${Date.now()}.png`;
      const {error:uploadError}=await sb.storage.from("video-assets").upload(path,blob,{contentType:"image/png",upsert:false});
      if(uploadError) throw uploadError;
      const {error:dbError}=await sb.from("project_assets").insert({
        project_id:projectId,user_id:user.id,storage_path:path,
        file_name:path.split("/").pop(),mime_type:"image/png",asset_type:"image"
      });
      if(dbError){ await sb.storage.from("video-assets").remove([path]); throw dbError; }
      await loadAssets();
      message("generation-message","¡Imagen generada y guardada en el almacenamiento privado de tu proyecto!");
    } catch(e) {
      message("generation-message",e.message,true);
    } finally {
      button.disabled=false;
      button.textContent="Generar imagen con IA";
    }
  }

  function applySpeechifyVoiceState(voices) {
    // The user explicitly approved every voice presented in the page catalog.
    // Approval is global: it is not limited to the cast of a previous production.
    const approved=voices.map(voice=>voice.id).filter(Boolean);
    window.VSAApprovedSpeechifyVoices=approved;
    localStorage.setItem("vsa_speechify_approved_voices",JSON.stringify(approved));
    window.VSAProductionEngine?.setVoices?.(voices);
    ["video-voice","speechify-test-voice"].forEach(selectId=>{
      const select=$(selectId);
      if(!select)return;
      const previous=select.value;
      select.replaceChildren();
      const placeholder=document.createElement("option");placeholder.value="";placeholder.textContent="Selecciona una voz aprobada";select.append(placeholder);
      voices.filter(voice=>window.VSAApprovedSpeechifyVoices.includes(voice.id)).forEach(voice=>{
        const option=document.createElement("option");option.value=voice.id;option.textContent=voice.display_name+" · "+voice.gender+" · "+voice.locale;select.append(option);
      });
      if(window.VSAApprovedSpeechifyVoices.includes(previous))select.value=previous;
    });
  }
  async function loadSpeechifyVoices(force=false) {
    if(!force&&Array.isArray(window.VSASpeechifyVoices)&&window.VSASpeechifyVoices.length){
      applySpeechifyVoiceState(window.VSASpeechifyVoices);
      return window.VSASpeechifyVoices;
    }
    const {data:{session},error}=await client().auth.getSession();
    if(error)throw error;
    if(!session?.access_token)throw new Error("Tu sesión expiró. Inicia sesión nuevamente.");
    const response=await fetch("/api/jobs",{
      method:"POST",
      headers:{"content-type":"application/json",authorization:"Bearer "+session.access_token},
      body:JSON.stringify({action:"list_speechify_voices"})
    });
    const result=await response.json().catch(()=>({}));
    if(!response.ok||!result.ok)throw new Error(result.message||result.error||"No se pudo consultar el catálogo de voces.");
    const voices=Array.isArray(result.voices)?result.voices:[];
    window.VSASpeechifyVoices=voices;
    applySpeechifyVoiceState(voices);
    return voices;
  }
  window.VSALoadSpeechifyVoices=loadSpeechifyVoices;

  function approveSpeechifyVoice(voice,button) {
    const approved=new Set(window.VSAApprovedSpeechifyVoices||[]);
    if(approved.has(voice.id))approved.delete(voice.id);else approved.add(voice.id);
    window.VSAApprovedSpeechifyVoices=[...approved];
    localStorage.setItem("vsa_speechify_approved_voices",JSON.stringify(window.VSAApprovedSpeechifyVoices));
    window.VSAProductionEngine?.setVoices?.(window.VSAApprovedSpeechifyVoices);
    button.textContent=approved.has(voice.id)?"Quitar aprobación":"Aprobar voz para personajes";
    applySpeechifyVoiceState(window.VSASpeechifyVoices||[]);
    window.VSARenderActiveProduction?.();
  }

  function addSpeechifyApprovalButton(card,voice) {
    const approved=(window.VSAApprovedSpeechifyVoices||[]).includes(voice.id);
    const approve=document.createElement("button");
    approve.type="button";approve.className="secondary";
    approve.textContent=approved?"Aprobada globalmente":"Pendiente de cargar catálogo";
    approve.disabled=true;
    approve.title="Todas las voces del catálogo español de México que aprobaste están habilitadas para cualquier producción.";
    card.append(approve);
  }

  async function generateVoicePreviews() {
    const button=$("voice-preview-generate");
    const root=$("voice-preview-results");
    if(!button||!root)return;
    try {
      button.disabled=true;
      button.textContent="Consultando catálogo mexicano…";
      root.replaceChildren();
      message("voice-preview-message","Cargando automáticamente las voces compatibles con español de México y Simba 3.0. Escucha una muestra y aprueba cada voz que quieras asignar. Las muestras oficiales no consumen caracteres.");
      const voices=await loadSpeechifyVoices();
      if(!voices.length)throw new Error("Speechify no devolvió voces compatibles con español de México (es-MX) y Simba 3.0.");
      for(const voice of voices){
        const card=document.createElement("article");
        card.className="project-card";
        card.style.cssText="padding:16px;margin:12px 0";
        const title=document.createElement("h4");title.textContent=voice.display_name;
        const label=document.createElement("p");label.className="muted";label.textContent=(voice.gender||"Género no especificado")+" · "+voice.locale+" · "+voice.id;
        card.append(title,label);
        if(voice.preview_audio){
          const player=document.createElement("audio");player.controls=true;player.preload="none";player.src=voice.preview_audio;player.style.cssText="display:block;width:100%;margin-top:10px";
          card.append(player);
          addSpeechifyApprovalButton(card,voice);
        }else{
          const note=document.createElement("p");note.className="hint";
          note.textContent="Speechify no proporcionó una muestra oficial para esta voz. Puedes generar una muestra breve de prueba; se descontarán sus caracteres de tu cuota gratuita.";
          card.append(note);
          const sampleButton=document.createElement("button");sampleButton.type="button";sampleButton.className="secondary";
          sampleButton.textContent="Generar muestra de voz para escuchar";
          sampleButton.addEventListener("click",async()=>{
            sampleButton.disabled=true;sampleButton.textContent="Generando muestra…";
            try{
              const token=await window.VSAGetSessionToken();
              const sampleText="Hola, esta es una muestra de voz en español de México para comprobar claridad, pronunciación y naturalidad.";
              const response=await fetch("/api/jobs",{method:"POST",headers:{"content-type":"application/json",authorization:"Bearer "+token},body:JSON.stringify({action:"generate_speech",text:sampleText,voice:voice.id})});
              if(!response.ok){const detail=await response.json().catch(()=>({}));throw new Error(detail.message||"Speechify no pudo generar la muestra.");}
              const blob=await response.blob();
              if(blob.size<512)throw new Error("Speechify devolvió una muestra vacía.");
              const player=document.createElement("audio");player.controls=true;player.preload="auto";player.src=URL.createObjectURL(blob);player.style.cssText="display:block;width:100%;margin-top:10px";
              sampleButton.replaceWith(player);
              addSpeechifyApprovalButton(card,voice);
              message("voice-preview-message","Muestra generada para "+voice.display_name+". Escúchala y, si estás conforme, pulsa «Aprobar voz para personajes». Se consumieron "+Array.from(sampleText).length+" caracteres de tu cuota gratuita.");
            }catch(error){message("voice-preview-message","No se pudo generar la muestra de "+voice.display_name+": "+error.message,true);sampleButton.disabled=false;sampleButton.textContent="Reintentar muestra de voz";}
          });
          card.append(sampleButton);
          if((window.VSAApprovedSpeechifyVoices||[]).includes(voice.id))addSpeechifyApprovalButton(card,voice);
        }
        root.append(card);
      }
      window.VSARenderActiveProduction?.();
      const approvedCount=(window.VSAApprovedSpeechifyVoices||[]).length;
      message("voice-preview-message","Catálogo cargado: "+voices.length+" voces es-MX. "+approvedCount+" voz/ voces aprobadas. Escucha las muestras y aprueba las que quieras; después aparecerán en Mecánico, Propietario y los demás personajes.");
    }catch(error){
      message("voice-preview-message","No se pudo cargar el catálogo Speechify: "+error.message,true);
      throw error;
    }finally{
      button.disabled=false;
      button.textContent="Actualizar catálogo y escuchar muestras";
    }
  }

  async function generateSpeechifyTestAudio() {
    const button=$("speechify-test-generate"),text=$("speechify-test-text")?.value.trim()||"";
    const voice=$("speechify-test-voice")?.value||"",player=$("speechify-test-player");
    try{
      if(!text)throw new Error("Escribe el texto que quieres escuchar.");
      if(Array.from(text).length>1200)throw new Error("La prueba admite hasta 1,200 caracteres.");
      if(!voice||!(window.VSAApprovedSpeechifyVoices||[]).includes(voice))throw new Error("Selecciona una voz que hayas aprobado en el catálogo.");
      const token=await window.VSAGetSessionToken();
      button.disabled=true;button.textContent="Generando audio Speechify…";
      message("speechify-test-message","Generando "+Array.from(text).length+" caracteres. Esta síntesis descuenta caracteres de tu cuota gratuita.");
      const response=await fetch("/api/jobs",{method:"POST",headers:{"content-type":"application/json",authorization:"Bearer "+token},body:JSON.stringify({action:"generate_speech",text,voice})});
      if(!response.ok){const detail=await response.json().catch(()=>({}));throw new Error(detail.message||"Speechify no pudo generar la prueba.");}
      const blob=await response.blob();
      if(blob.size<512)throw new Error("Speechify devolvió un audio vacío o incompleto.");
      if(player.dataset.objectUrl)URL.revokeObjectURL(player.dataset.objectUrl);
      const url=URL.createObjectURL(blob);player.src=url;player.dataset.objectUrl=url;
      player.play().catch(()=>{});
      message("speechify-test-message","Audio generado · "+Array.from(text).length+" caracteres · "+(response.headers.get("x-vsa-model")||"Speechify")+" · Si no inicia automáticamente, pulsa Reproducir.");
    }catch(error){message("speechify-test-message",error.message,true);}
    finally{button.disabled=false;button.textContent="Generar y reproducir prueba de voz";}
  }

  $("login-btn").addEventListener("click",()=>auth("login"));
  $("signup-btn").addEventListener("click",()=>auth("signup"));
  $("create-project-btn").addEventListener("click",createProject);
  $("upload-btn").addEventListener("click",uploadAsset);
  $("generate-image-btn").addEventListener("click",generateImage);
  $("refresh-btn").addEventListener("click",loadProjects);
  $("diagnose-btn")?.addEventListener("click",diagnoseConnection);
  $("voice-preview-generate")?.addEventListener("click",generateVoicePreviews);
  $("speechify-test-generate")?.addEventListener("click",generateSpeechifyTestAudio);

  window.addEventListener("vsa-video-created",async(event)=>{
    try{
      const projectId=$("generation-project").value;
      if(!projectId) throw new Error("Selecciona un proyecto para guardar el video.");
      const {data:{user},error:userError}=await client().auth.getUser();
      if(userError) throw userError;
      if(!user) throw new Error("Inicia sesión nuevamente para guardar el video.");
      const detail=event.detail||{};
      if(detail.remoteCpu&&detail.storagePath&&detail.assetId){
        await loadAssets();
        const registered=(window.VSAAvailableAssets||[]).some(asset=>String(asset.id)===String(detail.assetId));
        if(!registered)throw new Error("El MP4 se guardó en video-renders, pero no apareció en la biblioteca. Actualiza la biblioteca y verifica la migración de Supabase.");
        message("video-message","¡MP4 terminado en CPU remoto y registrado en la biblioteca privada del proyecto!");
        return;
      }
      const {blob,extension,mime}=detail;
      if(!blob||!extension||!mime) throw new Error("No se recibió el archivo de video.");
      const fileName="video-"+Date.now()+"."+extension;
      const path=user.id+"/"+projectId+"/"+fileName;
      const {error:uploadError}=await client().storage.from("video-assets").upload(path,blob,{contentType:mime,upsert:false});
      if(uploadError) throw uploadError;
      const {error:dbError}=await client().from("project_assets").insert({
        project_id:projectId,user_id:user.id,storage_path:path,file_name:fileName,
        mime_type:mime,asset_type:"video"
      });
      if(dbError){
        await client().storage.from("video-assets").remove([path]);
        throw dbError;
      }
      await loadAssets();
      message("video-message","¡Video creado y guardado en la biblioteca privada de tu proyecto!");
    }catch(error){
      message("video-message","El video está creado y puedes descargarlo, pero no se pudo guardar en la biblioteca: "+error.message,true);
    }
  });
  $("logout-btn").addEventListener("click",async()=>{
    const button=$("logout-btn");
    button.disabled=true;
    try {
      const {error}=await client().auth.signOut();
      if(error) throw error;
      $("app-panel").classList.add("hidden");
      $("auth-panel").classList.remove("hidden");
      message("auth-message","Sesión cerrada correctamente.");
    } catch(error) {
      message("project-message","No se pudo cerrar la sesión: "+error.message,true);
    } finally {
      button.disabled=false;
    }
  });
  $("supabase-url").value=localStorage.getItem("vsa_url")||"";
  $("supabase-key").value=localStorage.getItem("vsa_key")||"";
  try {
    if($("supabase-url").value && $("supabase-key").value) {
      connect();
      client().auth.getSession().then(({data})=>{if(data.session) showApp(data.session.user);});
    }
  } catch(e) {
    // Show a safe diagnostic without logging or exposing credentials.
    message("auth-message",e.message,true);
  }
})();
// Voice preview audition: three distinct Spanish Aura-2 samples, approval before production.
