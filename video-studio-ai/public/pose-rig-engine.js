(() => {
  "use strict";
  const WASM_ROOT="https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.22/wasm";
  const POSE_MODEL="https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task";
  const FACE_MODEL="https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task";
  let tasksPromise=null,opencvPromise=null;
  const imageCache=new Map(),rigCache=new Map(),segmentCache=new WeakMap();
  const clamp=(n,a,b)=>Math.max(a,Math.min(b,n));
  const point=(landmarks,index,w,h)=>({x:landmarks[index].x*w,y:landmarks[index].y*h});
  const distance=(a,b)=>Math.hypot(b.x-a.x,b.y-a.y);
  const angle=(a,b)=>Math.atan2(b.y-a.y,b.x-a.x);
  async function loadTasks(){
    if(tasksPromise)return tasksPromise;
    tasksPromise=(async()=>{
      const vision=await import("https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.22/+esm");
      const files=await vision.FilesetResolver.forVisionTasks(WASM_ROOT);
      const pose=await vision.PoseLandmarker.createFromOptions(files,{
        baseOptions:{modelAssetPath:POSE_MODEL,delegate:"CPU"},
        runningMode:"IMAGE",numPoses:4,outputSegmentationMasks:true
      });
      const face=await vision.FaceLandmarker.createFromOptions(files,{
        baseOptions:{modelAssetPath:FACE_MODEL,delegate:"CPU"},
        runningMode:"IMAGE",numFaces:1,outputFaceBlendshapes:false
      });
      return {pose,face};
    })().catch(error=>{tasksPromise=null;throw error;});
    return tasksPromise;
  }
  async function loadOpenCV(){
    if(window.cv?.Mat)return window.cv;
    if(opencvPromise)return opencvPromise;
    opencvPromise=new Promise((resolve,reject)=>{
      const ready=()=>{
        const cv=window.cv;
        if(cv?.Mat){resolve(cv);return;}
        if(cv){const previous=cv.onRuntimeInitialized;cv.onRuntimeInitialized=()=>{if(typeof previous==="function")previous();resolve(window.cv);};}
        else reject(new Error("OpenCV.js no se inicializó."));
      };
      let script=document.querySelector("script[data-vsa-opencv]");
      if(!script){
        script=document.createElement("script");script.async=true;
        script.src="https://docs.opencv.org/4.x/opencv.js";
        script.dataset.vsaOpencv="true";
        script.onerror=()=>reject(new Error("No se pudo cargar OpenCV.js para reconstruir el fondo sin GPU."));
        script.onload=ready;document.head.append(script);
      }else if(window.cv?.Mat)resolve(window.cv);else ready();
    }).catch(error=>{opencvPromise=null;throw error;});
    return opencvPromise;
  }
  async function inpaintMaster(sourceCanvas,maskValues,width,height){
    const cv=await loadOpenCV(),maskBytes=new Uint8Array(width*height);
    for(let i=0;i<maskBytes.length;i++)maskBytes[i]=maskValues[i]>.38?255:0;
    const source=cv.imread(sourceCanvas),rgb=new cv.Mat();
    const mask=cv.matFromArray(height,width,cv.CV_8UC1,maskBytes);
    const kernel=cv.getStructuringElement(cv.MORPH_ELLIPSE,new cv.Size(9,9));
    const expanded=new cv.Mat(),filled=new cv.Mat(),rgba=new cv.Mat();
    const output=document.createElement("canvas");output.width=width;output.height=height;
    try{
      cv.cvtColor(source,rgb,cv.COLOR_RGBA2RGB);
      cv.dilate(mask,expanded,kernel);
      cv.inpaint(rgb,expanded,filled,3,cv.INPAINT_TELEA);
      cv.cvtColor(filled,rgba,cv.COLOR_RGB2RGBA);
      cv.imshow(output,rgba);
      return output;
    }finally{source.delete();rgb.delete();mask.delete();kernel.delete();expanded.delete();filled.delete();rgba.delete();}
  }
  async function makeMasterRigs(masterFrame,segment){
    const source=sourceCanvas(masterFrame),{pose}=await loadTasks();
    const detected=pose.detect(source.canvas),landmarks=detected.landmarks||[],masks=detected.segmentationMasks||[];
    if(!landmarks.length||!masks.length)return {background:masterFrame,rigs:[]};
    const union=new Float32Array(source.width*source.height),rigs=[];
    for(let index=0;index<Math.min(landmarks.length,masks.length);index++){
      const mask=masks[index],values=mask.getAsFloat32Array(),mw=mask.width,mh=mask.height;
      const cutout=document.createElement("canvas");cutout.width=source.width;cutout.height=source.height;
      const cutoutCtx=cutout.getContext("2d",{willReadFrequently:true});
      const pixels=source.ctx.getImageData(0,0,source.width,source.height);
      for(let y=0;y<source.height;y++)for(let x=0;x<source.width;x++){
        const target=y*source.width+x;
        const maskIndex=Math.min(mh-1,Math.floor(y*mh/source.height))*mw+Math.min(mw-1,Math.floor(x*mw/source.width));
        const value=values[maskIndex]||0;
        if(value>union[target])union[target]=value;
        pixels.data[target*4+3]=Math.round(pixels.data[target*4+3]*clamp(value,0,1));
      }
      cutoutCtx.putImageData(pixels,0,0);
      try{
        const rig=await makeRig(cutout);
        rig.placement="master";
        rig.characterName=segment.characters?.[index]||"Personaje "+(index+1);
        rigs.push({name:rig.characterName,rig,placement:"master"});
      }catch(error){
        if(error?.message)console.warn("VSA auto-rig:",error.message);
      }
      mask.close?.();
    }
    if(!rigs.length)return {background:masterFrame,rigs:[]};
    try{
      const background=await inpaintMaster(source.canvas,union,source.width,source.height);
      return {background,rigs};
    }catch(error){
      return {background:masterFrame,rigs:[],warning:"No se pudo limpiar el fondo de la imagen maestra; se conserva intacta y no se superponen personajes duplicados."};
    }
  }
  function sourceCanvas(image){
    const canvas=document.createElement("canvas");
    canvas.width=image.naturalWidth||image.width;canvas.height=image.naturalHeight||image.height;
    const ctx=canvas.getContext("2d",{willReadFrequently:true});
    ctx.drawImage(image,0,0);
    return {canvas,ctx,width:canvas.width,height:canvas.height};
  }
  function hasAlpha(ctx,width,height){
    const data=ctx.getImageData(0,0,width,height).data;
    const step=Math.max(4,Math.floor(data.length/50000/4)*4);
    for(let i=3;i<data.length;i+=step)if(data[i]<245)return true;
    return false;
  }
  function makePart(source,drawMask,pivot,name,baseAngle=0,bounds=null){
    const left=clamp(Math.floor(bounds?.left??0),0,source.width-1);
    const top=clamp(Math.floor(bounds?.top??0),0,source.height-1);
    const right=clamp(Math.ceil(bounds?.right??source.width),left+1,source.width);
    const bottom=clamp(Math.ceil(bounds?.bottom??source.height),top+1,source.height);
    const canvas=document.createElement("canvas");canvas.width=right-left;canvas.height=bottom-top;
    const ctx=canvas.getContext("2d");
    ctx.save();ctx.translate(-left,-top);ctx.beginPath();drawMask(ctx);ctx.clip();
    ctx.drawImage(source.canvas,0,0);ctx.restore();
    return {name,canvas,pivot,offset:{x:left,y:top},baseAngle};
  }
  function capsule(ctx,a,b,radius){
    ctx.lineCap="round";ctx.lineJoin="round";ctx.lineWidth=Math.max(2,radius*2);
    ctx.moveTo(a.x,a.y);ctx.lineTo(b.x,b.y);ctx.stroke();
  }
  function polygon(ctx,points){
    ctx.moveTo(points[0].x,points[0].y);
    for(let i=1;i<points.length;i++)ctx.lineTo(points[i].x,points[i].y);
    ctx.closePath();
  }
  function makeRig(image){
    const source=sourceCanvas(image);
    if(!hasAlpha(source.ctx,source.width,source.height))
      throw new Error("El recurso de personaje no tiene transparencia. Para rigging automático se requiere una capa PNG transparente derivada de la imagen maestra.");
    const detector=document.createElement("canvas");detector.width=source.width;detector.height=source.height;
    const dctx=detector.getContext("2d");dctx.fillStyle="#fff";dctx.fillRect(0,0,detector.width,detector.height);dctx.drawImage(source.canvas,0,0);
    return loadTasks().then(({pose,face})=>{
      const poseResult=pose.detect(detector),faceResult=face.detect(detector);
      const landmarks=poseResult.landmarks?.[0];
      if(!landmarks||landmarks.length<29)throw new Error("No se detectaron suficientes articulaciones en el PNG transparente.");
      const w=source.width,h=source.height;
      const P=i=>point(landmarks,i,w,h);
      const joints={
        nose:P(0),leftShoulder:P(11),rightShoulder:P(12),leftElbow:P(13),rightElbow:P(14),
        leftWrist:P(15),rightWrist:P(16),leftHip:P(23),rightHip:P(24),
        leftKnee:P(25),rightKnee:P(26),leftAnkle:P(27),rightAnkle:P(28)
      };
      const parts=[];
      const addBone=(name,from,to,radiusFactor)=>{
        const a=joints[from],b=joints[to],len=distance(a,b);
        if(len<8)return;
        const radius=Math.max(5,len*radiusFactor);
        const bounds={left:Math.min(a.x,b.x)-radius,top:Math.min(a.y,b.y)-radius,right:Math.max(a.x,b.x)+radius,bottom:Math.max(a.y,b.y)+radius};
        parts.push(makePart(source,ctx=>{ctx.beginPath();capsule(ctx,a,b,radius);},a,name,angle(a,b),bounds));
      };
      const shoulderCenter={x:(joints.leftShoulder.x+joints.rightShoulder.x)/2,y:(joints.leftShoulder.y+joints.rightShoulder.y)/2};
      const hipCenter={x:(joints.leftHip.x+joints.rightHip.x)/2,y:(joints.leftHip.y+joints.rightHip.y)/2};
      const torsoPoints=[
        {x:joints.leftShoulder.x-12,y:joints.leftShoulder.y-4},
        {x:joints.rightShoulder.x+12,y:joints.rightShoulder.y-4},
        {x:joints.rightHip.x+10,y:joints.rightHip.y+6},
        {x:joints.leftHip.x-10,y:joints.leftHip.y+6}
      ];
      parts.push(makePart(source,ctx=>{ctx.beginPath();polygon(ctx,torsoPoints);},shoulderCenter,"torso",0,{
        left:Math.min(...torsoPoints.map(p=>p.x))-2,top:Math.min(...torsoPoints.map(p=>p.y))-2,
        right:Math.max(...torsoPoints.map(p=>p.x))+2,bottom:Math.max(...torsoPoints.map(p=>p.y))+2
      }));
      addBone("leftUpperArm","leftShoulder","leftElbow",.27);
      addBone("leftForearm","leftElbow","leftWrist",.23);
      addBone("rightUpperArm","rightShoulder","rightElbow",.27);
      addBone("rightForearm","rightElbow","rightWrist",.23);
      addBone("leftThigh","leftHip","leftKnee",.30);
      addBone("leftShin","leftKnee","leftAnkle",.23);
      addBone("rightThigh","rightHip","rightKnee",.30);
      addBone("rightShin","rightKnee","rightAnkle",.23);
      const facePoints=faceResult.faceLandmarks?.[0]||null;
      let headPivot=shoulderCenter,headRadius=distance(joints.nose,shoulderCenter)*.22;
      if(facePoints?.length){
        const outline=[10,338,297,332,284,251,389,356,454,323,361,288,397,365,379,378,400,377,152,148,176,149,150,136,172,58,132,93,234,127,162,21,54,103,67,109]
          .map(index=>({x:facePoints[index].x*w,y:facePoints[index].y*h}));
        const xs=outline.map(p=>p.x),ys=outline.map(p=>p.y);
        const left=Math.min(...xs),right=Math.max(...xs),top=Math.min(...ys),bottom=Math.max(...ys);
        headPivot={x:(left+right)/2,y:(top+bottom)/2};
        const rx=(right-left)*.59,ry=(bottom-top)*.59;
        parts.push(makePart(source,ctx=>{
          ctx.beginPath();ctx.ellipse(headPivot.x,headPivot.y,rx,ry,0,0,Math.PI*2);
        },headPivot,"head",0,{left:headPivot.x-rx,top:headPivot.y-ry,right:headPivot.x+rx,bottom:headPivot.y+ry}));
      }else{
        const earSpan=distance(P(7),P(8));
        headRadius=Math.max(18,earSpan*.58);
        const headCenter={x:joints.nose.x,y:joints.nose.y-headRadius*.35},rx=headRadius*.72,ry=headRadius;
        parts.push(makePart(source,ctx=>{ctx.beginPath();ctx.ellipse(headCenter.x,headCenter.y,rx,ry,0,0,Math.PI*2);},joints.nose,"head",0,{
          left:headCenter.x-rx,top:headCenter.y-ry,right:headCenter.x+rx,bottom:headCenter.y+ry
        }));
      }
      const cheekColor=()=>{
        if(!facePoints)return "#c99078";
        const sample=[116,345].map(index=>{
          const p=facePoints[index],x=clamp(Math.round(p.x*w),0,w-1),y=clamp(Math.round(p.y*h),0,h-1);
          return source.ctx.getImageData(x,y,1,1).data;
        });
        const rgb=[0,1,2].map(i=>Math.round((sample[0][i]+sample[1][i])/2));
        return "rgb("+rgb.join(",")+")";
      };
      let faceData=null;
      if(facePoints){
        const xy=index=>({x:facePoints[index].x*w,y:facePoints[index].y*h});
        faceData={leftEye:[xy(33),xy(133)],rightEye:[xy(362),xy(263)],
          mouthLeft:xy(61),mouthRight:xy(291),mouthTop:xy(13),mouthBottom:xy(14),
          skin:cheekColor(),center:xy(1)};
      }
      return {width:w,height:h,parts,joints,face:faceData,headPivot};
    });
  }
  function buildVisemes(text,duration){
    const tokens=[...String(text||"").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g,"")].filter(char=>/[a-zñ]/i.test(char));
    if(!tokens.length)return [];
    const map=char=>/[aá]/i.test(char)?"A":/[eéií]/i.test(char)?"E":/[oó]/i.test(char)?"O":/[uú]/i.test(char)?"U":/[mbp]/i.test(char)?"MBP":/[fv]/i.test(char)?"FV":/[szcx]/i.test(char)?"S":/[ltdn]/i.test(char)?"D":"E";
    const weights=tokens.map(char=>/[aeiouáéíóú]/i.test(char)?1.25:1);
    const total=weights.reduce((sum,value)=>sum+value,0);
    let cursor=0;
    return tokens.map((char,index)=>{
      const span=duration*weights[index]/total,start=cursor;cursor+=span;
      return {viseme:map(char),start,end:cursor};
    });
  }
  function activeViseme(segment,progress,character){
    const time=progress*Number(segment.durationSeconds||15);
    const tracks=(segment.visemeTracks||[]).filter(track=>String(track.character||"").toLowerCase()===String(character||"").toLowerCase());
    const track=tracks.find(item=>time>=item.startSeconds&&time<=item.startSeconds+item.durationSeconds);
    if(!track)return "REST";
    const local=time-track.startSeconds;
    return track.visemes.find(item=>local>=item.start&&local<=item.end)?.viseme||"REST";
  }
  function drawFace(ctx,rig,segment,progress,character,headDelta){
    const face=rig.face;if(!face)return;
    const time=progress*Number(segment.durationSeconds||15);
    const viseme=activeViseme(segment,progress,character);
    const mood=String(segment.mood||"").toLowerCase();
    const surprised=/sorpresa|sorprendido|asombro|impacto/.test(mood);
    const sad=/triste|melanc|dolor|llanto/.test(mood);
    const angry=/enojo|ira|furia|amenaza/.test(mood);
    ctx.save();
    ctx.translate(rig.headPivot.x,rig.headPivot.y);ctx.rotate(headDelta);ctx.translate(-rig.headPivot.x,-rig.headPivot.y);
    const mouthWidth=Math.max(7,distance(face.mouthLeft,face.mouthRight)*.55);
    const mouthHeight=Math.max(3,distance(face.mouthTop,face.mouthBottom)*1.8);
    const cx=(face.mouthLeft.x+face.mouthRight.x)/2,cy=(face.mouthTop.y+face.mouthBottom.y)/2;
    const patch=mouthWidth*.75;
    ctx.fillStyle=face.skin;ctx.beginPath();ctx.ellipse(cx,cy,patch,mouthHeight*1.7,0,0,Math.PI*2);ctx.fill();
    const eye=(pair,tilt)=>{
      const x=(pair[0].x+pair[1].x)/2,y=(pair[0].y+pair[1].y)/2;
      const ew=Math.max(5,distance(pair[0],pair[1])*.38),eh=Math.max(2,ew*(surprised?.48:.22));
      ctx.fillStyle=face.skin;ctx.beginPath();ctx.ellipse(x,y,ew*1.35,eh*2.1,tilt,0,Math.PI*2);ctx.fill();
      ctx.fillStyle="#f7eee4";ctx.beginPath();ctx.ellipse(x,y,ew,eh,tilt,0,Math.PI*2);ctx.fill();
      ctx.fillStyle="#241c1a";ctx.beginPath();ctx.ellipse(x,y,Math.max(1.5,ew*.24),Math.max(2,eh*.9),tilt,0,Math.PI*2);ctx.fill();
    };
    eye(face.leftEye,0);eye(face.rightEye,0);
    const brow=(pair,tilt)=>{
      const x=(pair[0].x+pair[1].x)/2,y=Math.min(pair[0].y,pair[1].y)-mouthHeight*3;
      ctx.strokeStyle="#34251f";ctx.lineWidth=Math.max(2,mouthWidth*.12);ctx.lineCap="round";
      ctx.beginPath();ctx.moveTo(x-mouthWidth*.45,y+(angry?mouthHeight*.25:0));
      ctx.quadraticCurveTo(x,y-(sad?mouthHeight*.3:surprised?mouthHeight*.55:0),x+mouthWidth*.45,y+(angry?mouthHeight*.25:0));ctx.stroke();
    };
    brow(face.leftEye);brow(face.rightEye);
    const openness=viseme==="A"?.95:viseme==="O"?.78:viseme==="U"?.55:viseme==="E"?.34:viseme==="FV"?.18:viseme==="S"?.12:viseme==="MBP"?.025:viseme==="REST"?(surprised?.65:sad?.08:.12):.3;
    ctx.fillStyle="#32151a";ctx.beginPath();
    if(viseme==="O"||viseme==="U"||surprised)ctx.ellipse(cx,cy,mouthWidth*.32,mouthHeight*(.6+openness),0,0,Math.PI*2);
    else{
      ctx.moveTo(cx-mouthWidth,cy);
      ctx.quadraticCurveTo(cx,cy-mouthHeight*(.25+openness*1.8),cx+mouthWidth,cy);
      ctx.quadraticCurveTo(cx,cy+mouthHeight*(.25+openness*1.8),cx-mouthWidth,cy);
    }
    ctx.fill();
    if(openness>.45){ctx.fillStyle="#f5e8df";ctx.fillRect(cx-mouthWidth*.55,cy-mouthHeight*.3,mouthWidth*1.1,Math.max(1,mouthHeight*.24));}
    ctx.restore();
  }
  function drawPart(ctx,part,delta){
    ctx.save();ctx.translate(part.pivot.x,part.pivot.y);ctx.rotate(delta||0);
    ctx.drawImage(part.canvas,part.offset.x-part.pivot.x,part.offset.y-part.pivot.y);ctx.restore();
  }
  function motionFor(name,action,phase){
    if(window.VSAActionMotion?.delta)return window.VSAActionMotion.delta("human",name,action,phase);
    return 0;
  }
  function actionText(segment){
    return [
      segment.shotDescription,segment.shotTitle,
      ...(Array.isArray(segment.actions)?segment.actions.map(action=>[action.actor,action.verb,action.target,action.manner].join(" ")):[])
    ].join(" ").toLowerCase();
  }
  function actionTextFor(segment,character){
    const name=String(character||"").trim().toLowerCase();
    const matching=(Array.isArray(segment.actions)?segment.actions:[])
      .filter(action=>String(action.actor||"").trim().toLowerCase()===name);
    if(matching.length)return matching.map(action=>[action.verb,action.target,action.manner].join(" ")).join(" ");
    const actorCount=new Set((segment.actions||[]).map(action=>String(action.actor||"").trim().toLowerCase()).filter(Boolean)).size;
    return actorCount<=1?actionText(segment):[segment.shotDescription,segment.shotTitle].join(" ");
  }
  // Configurable CPU sprite rigs for non-human subjects. The rig specification
  // is authored from the same transparent derivative of the assigned master.
  // No generative model, GPU, or replacement frame is used.
  function makeConfiguredRig(image,reference){
    const spec=reference?.rigSpec;
    if(!spec||!["animal","vehicle","object","fruit","plant","robot","creature"].includes(String(spec.kind||"").toLowerCase()))
      throw new Error("El personaje no tiene una ficha de rig especializado.");
    const source=sourceCanvas(image);
    if(!hasAlpha(source.ctx,source.width,source.height))
      throw new Error("El rig especializado requiere PNG transparente derivado de la imagen maestra.");
    const w=source.width,h=source.height,parts=[];
    const xy=p=>({x:clamp(Number(p?.x)||0,0,1)*w,y:clamp(Number(p?.y)||0,0,1)*h});
    const crop=(name,shape,pivot,baseAngle=0)=>{
      const pts=shape.map(xy),center=xy(pivot||{x:.5,y:.5});
      const xs=pts.map(p=>p.x),ys=pts.map(p=>p.y),pad=4;
      const bounds={left:Math.min(...xs)-pad,top:Math.min(...ys)-pad,right:Math.max(...xs)+pad,bottom:Math.max(...ys)+pad};
      parts.push(makePart(source,ctx=>{ctx.beginPath();polygon(ctx,pts);},center,name,baseAngle,bounds));
    };
    if(Array.isArray(spec.parts)){
      for(const part of spec.parts){
        if(!part?.name||!Array.isArray(part.points)||part.points.length<3)continue;
        crop(String(part.name),part.points,part.pivot||{x:.5,y:.5});
      }
    }
    if(Array.isArray(spec.wheels)){
      for(let i=0;i<spec.wheels.length;i++){
        const wheel=spec.wheels[i],center=xy(wheel.center),radius=clamp(Number(wheel.radius)||.05,.008,.25)*Math.min(w,h);
        const bounds={left:center.x-radius,top:center.y-radius,right:center.x+radius,bottom:center.y+radius};
        parts.push(makePart(source,ctx=>{ctx.beginPath();ctx.arc(center.x,center.y,radius,0,Math.PI*2);},center,"wheel"+i,0,bounds));
      }
    }
    if(!parts.length){
      const pivot=xy(spec.pivot||{x:.5,y:.5});
      parts.push(makePart(source,ctx=>{ctx.rect(0,0,w,h);},pivot,"body",0,{left:0,top:0,right:w,bottom:h}));
    }
    let face=null;
    if(spec.face){
      const f=spec.face;
      const pair=value=>Array.isArray(value)&&value.length===2?value.map(xy):null;
      const leftEye=pair(f.leftEye),rightEye=pair(f.rightEye);
      const mouthLeft=xy(f.mouthLeft),mouthRight=xy(f.mouthRight);
      if(leftEye&&rightEye&&f.mouthLeft&&f.mouthRight){
        face={leftEye,rightEye,mouthLeft,mouthRight,mouthTop:xy(f.mouthTop||{x:.5,y:.7}),mouthBottom:xy(f.mouthBottom||{x:.5,y:.74}),skin:String(f.skin||"transparent"),center:xy(f.center||{x:.5,y:.5})};
      }
    }
    return {width:w,height:h,parts,joints:{},face,headPivot:xy(spec.pivot||{x:.5,y:.5}),kind:String(spec.kind).toLowerCase(),configured:true};
  }
  function configuredMotion(part,rig,action,phase){
    if(window.VSAActionMotion?.delta)return window.VSAActionMotion.delta(rig.kind||rig.spec?.kind||"object",part.name,action,phase);
    return 0;
  }
  async function prepareCharacter(url,reference){
    const cacheKey=url+"::"+JSON.stringify(reference?.rigSpec||{});
    if(rigCache.has(cacheKey))return rigCache.get(cacheKey);
    const task=loadImage(url).then(image=>makeRig(image).catch(()=>makeConfiguredRig(image,reference)));
    rigCache.set(cacheKey,task);
    try{return await task;}catch(error){rigCache.delete(cacheKey);throw error;}
  }
  function loadImage(url){
    if(imageCache.has(url))return imageCache.get(url);
    const task=new Promise((resolve,reject)=>{
      const image=new Image();image.crossOrigin="anonymous";
      image.onload=()=>resolve(image);image.onerror=()=>reject(new Error("No se pudo cargar la capa transparente "+url));
      image.src=url;
    });
    imageCache.set(url,task);return task;
  }
  async function prepareSegment(segment,masterFrame){
    const imageUrl=segment.assets?.image?.url||"";
    const cached=segmentCache.get(segment);
    if(cached?.imageUrl===imageUrl)return cached.promise;
    const task=(async()=>{
      const automatic=masterFrame?await makeMasterRigs(masterFrame,segment):{background:masterFrame||null,rigs:[]};
      const references=Array.isArray(segment.references?.characters)?segment.references.characters:[];
      const expected=[...new Set([
        ...(Array.isArray(segment.characters)?segment.characters:[]),
        ...(Array.isArray(segment.dialogues)?segment.dialogues.map(line=>line.character):[]),
        ...(Array.isArray(segment.actions)?segment.actions.map(action=>action.actor):[])
      ].map(value=>String(value||"").trim().toLowerCase()).filter(Boolean))];
      const present=new Set((automatic.rigs||[]).map(item=>String(item.name||"").trim().toLowerCase()));
      const needed=references.filter(reference=>{
        const name=String(reference.character||reference.name||"Personaje").trim().toLowerCase();
        return !expected.length||(!present.has(name)&&expected.includes(name));
      });
      const rigs=[...(automatic.rigs||[])];
      for(const reference of needed){
        if(!reference.url)continue;
        const rig=await prepareCharacter(reference.url,reference);
        const name=reference.character||reference.name||"Personaje";
        rigs.push({name,reference,rig:{...rig,characterName:name},placement:"reference"});
      }
      return {background:automatic.background||masterFrame||null,rigs,warning:automatic.warning||null};
    })();
    segmentCache.set(segment,{imageUrl,promise:task});
    try{return await task;}catch(error){segmentCache.delete(segment);throw error;}
  }
  function draw(ctx,canvas,segment,progress,prepared,transform={}){
    const rigs=prepared?.rigs||[];
    const phase=clamp(progress,0,1);
    rigs.forEach(({name,rig,reference,placement},index)=>{
      const action=actionTextFor(segment,name);
      const root=window.VSAActionMotion?.rootMotion
        ?window.VSAActionMotion.rootMotion(rig.kind||reference?.rigSpec?.kind||"human",action,phase)
        :{x:0,y:0,rotation:0};
      if(placement==="master"){
        ctx.save();
        ctx.translate((transform.x||0)+root.x*canvas.width,(transform.y||0)+root.y*canvas.height);
        ctx.scale(transform.scale||1,transform.scale||1);
        const order=rig.configured?rig.parts.map(item=>item.name):["leftThigh","leftShin","rightThigh","rightShin","torso","leftUpperArm","leftForearm","rightUpperArm","rightForearm","head"];
        order.forEach(partName=>{
          const part=rig.parts.find(item=>item.name===partName);if(!part)return;
          drawPart(ctx,part,rig.configured?configuredMotion(part,rig,action,phase):motionFor(partName,action,phase));
          if(partName==="head")drawFace(ctx,rig,segment,phase,name,0);
        });
        if(rig.configured&&rig.face&&!order.includes("head"))drawFace(ctx,rig,segment,phase,name,0);
        ctx.restore();return;
      }
      const maxWidth=canvas.width*.27,maxHeight=canvas.height*.62;
      const scale=Math.min(maxWidth/rig.width,maxHeight/rig.height);
      const targetW=rig.width*scale,targetH=rig.height*scale;
      const pos=reference?.position||{};
      const centerX=Number.isFinite(Number(pos.x))?clamp(Number(pos.x)+root.x,.04,.96):clamp(.25+index*.28+root.x,.04,.96);
      const centerY=Number.isFinite(Number(pos.y))?clamp(Number(pos.y)+root.y,.04,.96):clamp(.60+root.y,.04,.96);
      const x=canvas.width*centerX-targetW/2,y=canvas.height*centerY-targetH/2;
      ctx.save();ctx.translate(x,y);ctx.scale(scale,scale);
      const order=rig.configured?rig.parts.map(item=>item.name):["leftThigh","leftShin","rightThigh","rightShin","torso","leftUpperArm","leftForearm","rightUpperArm","rightForearm","head"];
      order.forEach(partName=>{
        const part=rig.parts.find(item=>item.name===partName);if(!part)return;
        drawPart(ctx,part,rig.configured?configuredMotion(part,rig,action,phase):motionFor(partName,action,phase));
        if(partName==="head")drawFace(ctx,rig,segment,phase,name,0);
      });
      if(rig.configured&&rig.face&&!order.includes("head"))drawFace(ctx,rig,segment,phase,name,0);
      ctx.restore();
    });
  }
  window.VSARigEngine={prepareSegment,draw,buildVisemes,releaseSegment:segment=>segmentCache.delete(segment),version:"cpu-specialized-configured-rigs6"};
})();