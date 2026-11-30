(() => {
  "use strict";
  const cache=new Map();
  function load(url){
    if(!url)return Promise.resolve(null);
    if(cache.has(url))return cache.get(url);
    const promise=new Promise((resolve,reject)=>{
      const image=new Image();image.crossOrigin="anonymous";
      image.onload=()=>resolve(image);image.onerror=()=>reject(new Error("No se pudo cargar la imagen maestra: "+url));
      image.src=url;
    });
    cache.set(url,promise);return promise;
  }
  async function draw(ctx,canvas,segment,progress,masterFrame){
    const width=canvas.width,height=canvas.height;
    ctx.save();
    ctx.setTransform(1,0,0,1,0,0);
    ctx.fillStyle="#000";ctx.fillRect(0,0,width,height);
    if(!masterFrame)throw new Error(segment.id+": falta el fotograma maestro asignado.");
    // The assigned master is the only background source. No zoom, pan, crop,
    // color grade, regenerated still, or replacement image is applied.
    const scale=Math.min(width/masterFrame.naturalWidth,height/masterFrame.naturalHeight);
    const drawWidth=masterFrame.naturalWidth*scale,drawHeight=masterFrame.naturalHeight*scale;
    ctx.drawImage(masterFrame,(width-drawWidth)/2,(height-drawHeight)/2,drawWidth,drawHeight);
    // Animated cut-outs may be composited only when a validated rigid rig exists.
    if(window.VSARigEngine?.draw&&Array.isArray(segment.references?.characters)&&segment.references.characters.length){
      await window.VSARigEngine.draw(ctx,canvas,segment,progress);
    }
    ctx.restore();
  }
  window.VSAMotionEngine={draw,load,clear:()=>cache.clear(),version:"master-frame-locked1"};
})();