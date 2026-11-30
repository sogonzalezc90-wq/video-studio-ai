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
  async function prepare(segment,masterFrame){
    if(!masterFrame)throw new Error(segment.id+": falta el fotograma maestro asignado.");
    return window.VSARigEngine?.prepareSegment
      ?await window.VSARigEngine.prepareSegment(segment,masterFrame):{background:masterFrame,rigs:[]};
  }
  async function draw(ctx,canvas,segment,progress,masterFrame,preparedRig){
    const width=canvas.width,height=canvas.height;
    const prepared=preparedRig||await prepare(segment,masterFrame);
    const background=prepared?.background||masterFrame;
    ctx.save();ctx.setTransform(1,0,0,1,0,0);
    ctx.fillStyle="#000";ctx.fillRect(0,0,width,height);
    // The assigned master remains the only visual source. The optional cleaned
    // background is an inpainted derivative of this exact master, never a new frame.
    const sourceWidth=masterFrame.naturalWidth||masterFrame.width;
    const sourceHeight=masterFrame.naturalHeight||masterFrame.height;
    const scale=Math.min(width/sourceWidth,height/sourceHeight);
    const drawWidth=sourceWidth*scale,drawHeight=sourceHeight*scale;
    const x=(width-drawWidth)/2,y=(height-drawHeight)/2;
    ctx.drawImage(background,x,y,drawWidth,drawHeight);
    if(window.VSARigEngine?.draw&&prepared?.rigs?.length)
      window.VSARigEngine.draw(ctx,canvas,segment,progress,prepared,{x,y,scale});
    ctx.restore();
  }
  window.VSAMotionEngine={draw,prepare,load,clear:()=>cache.clear(),version:"master-frame-cpu-rig4"};
})();