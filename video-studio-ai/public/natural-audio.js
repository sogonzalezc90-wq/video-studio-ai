(() => {
  "use strict";
  const ASSETS = {
    rain: "/audio/rain.ogg?v=20261202-natural7",
    forest: "/audio/forest.ogg?v=20261202-natural7",
    birds: "/audio/birds.ogg?v=20261202-natural7",
    footsteps: "/audio/footsteps.ogg?v=20261202-natural7",
    cafe: "/audio/cafe.ogg?v=20261202-natural7",
    city: "/audio/city.ogg?v=20261202-natural7",
    engine: "/audio/engine.ogg?v=20261202-natural7",
    engine_start: "/audio/engine_start.ogg?v=20261202-natural7",
    workshop: "/audio/workshop.ogg?v=20261202-natural7",
    door: "/audio/door.ogg?v=20261202-natural7",
    water: "/audio/water.ogg?v=20261202-natural7",
    factory: "/audio/factory.ogg?v=20261202-natural7",
    plant_engine: "/audio/plant_engine.ogg?v=20261202-natural7",
    pots: "/audio/pots.ogg?v=20261202-natural7",
    cutlery: "/audio/cutlery.ogg?v=20261202-natural7",
    car_horn: "/audio/car_horn.wav?v=20261202-natural7",
    coffee: "/audio/coffee.ogg?v=20261202-natural7",
    boiling: "/audio/boiling.ogg?v=20261202-natural7",
    frying: "/audio/frying.ogg?v=20261202-natural7",
    chopping: "/audio/chopping.ogg?v=20261202-natural7",
    siren: "/audio/siren.ogg?v=20261202-natural7",
    alarm: "/audio/alarm.ogg?v=20261202-natural7",
    medical: "/audio/medical.ogg?v=20261202-natural7"
  };
  const CUES = {
    lluvia:["rain"], rain:["rain"],
    viento_ambiente:["forest"], wind:["forest"], forest:["forest"],
    aves:["birds"], birds:["birds"], pasos:["footsteps"], footsteps:["footsteps"], ambiente_zoologico:["forest","birds"], zoo:["forest","birds"],
    ambiente_parque:["forest","birds"], park:["forest","birds"], farm:["forest","birds"],
    ambiente_cafeteria:["cafe"], cafe:["cafe"], cafeteria:["cafe"],
    ambiente_restaurante:["cafe"], restaurant:["cafe"],
    ambiente_mercado:["cafe"], market:["cafe"], ambiente_plaza_comercial:["cafe"], mall:["cafe"],
    ambiente_escuela:["cafe"], school:["cafe"], ambiente_hotel:["cafe"], hotel:["cafe"],
    conversaciones_fondo:["cafe"], chatter:["cafe"], crowd:["cafe"], multitud:["cafe"],
    trafico_calle:["city"], ambiente_calle:["city"], street:["city"], city:["city"],
    ambiente_autodromo:["engine"], ambiente_autobus:["city"], motor_automovil:["engine"], motor_motocicleta:["engine"],
    engine_start:["engine_start"], arranque_motor:["engine_start"], ignition:["engine_start"],
    car:["engine"], motorcycle:["engine"], racetrack:["engine"], race:["engine"],
    herramientas_taller:["workshop"], workshop:["workshop"], ambiente_construccion:["workshop"],
    construction:["workshop"],
    puerta:["door"], door:["door"],
    agua:["water"], water:["water"], river:["water"],
    ambiente_fabrica:["factory"], ambiente_fábrica:["factory"], ambiente_planta_industrial:["factory"],
    ambiente_produccion:["factory"], factory:["factory"], industrial:["factory"],
    motor_industrial:["plant_engine"], motores_industriales:["plant_engine"], motor_planta:["plant_engine"],
    motores_planta:["plant_engine"], plant_motor:["plant_engine"], banda_transportadora:["factory"],
    cooking:["pots"], frying:["frying"], boiling:["boiling"], chopping:["chopping"],
    ollas:["pots"], olla:["pots"], cacerola:["pots"], pots:["pots"],
    cucharas:["cutlery"], cubiertos:["cutlery"], cutlery:["cutlery"],
    cafetera:["coffee"], maquina_de_cafe:["coffee"], espresso:["coffee"], coffee:["coffee"],
    claxon:["car_horn"], cláxon:["car_horn"], bocina:["car_horn"], honk:["car_horn"],
    sirena_patrulla:["siren"], sirenas_patrulla:["siren"], sirena_ambulancia:["siren"], siren:["siren"],
    monitor_cardiaco:["medical"], equipo_medico:["medical"], medical:["medical"],
    sirena:["siren"], alarm:["alarm"]
  };
  const ONE_SHOT = new Set(["door", "car_horn", "engine_start", "pots", "cutlery", "coffee", "boiling", "frying", "chopping", "siren", "alarm"]);
  const decoded = new WeakMap();
  function assetKeys(cues) {
    const keys = new Set();
    for (const cue of cues || []) for (const key of (CUES[cue] || (ASSETS[cue] ? [cue] : []))) keys.add(key);
    return [...keys];
  }
  async function load(context, cues, onStatus) {
    let cache = decoded.get(context);
    if (!cache) { cache = new Map(); decoded.set(context, cache); }
    const keys = assetKeys(cues);
    await Promise.all(keys.map(async key => {
      if (cache.has(key)) return cache.get(key);
      const task = (async () => {
        if (onStatus) onStatus("Cargando ambiente natural: " + key + "…");
        const response = await fetch(ASSETS[key], { mode: "same-origin", cache: "force-cache" });
        if (!response.ok) throw new Error("No se pudo descargar el sonido natural '" + key + "' (" + response.status + ").");
        const bytes = await response.arrayBuffer();
        if (bytes.byteLength < 2048) throw new Error("El archivo de ambiente '" + key + "' está vacío o incompleto.");
        return context.decodeAudioData(bytes.slice(0));
      })();
      cache.set(key, task);
      try { cache.set(key, await task); } catch (error) { cache.delete(key); throw error; }
    }));
    return {
      keys,
      play(destination, cue, when, duration, level = 0.14) {
        const names = CUES[cue] || (ASSETS[cue] ? [cue] : []);
        const started = [];
        for (const key of names) {
          const buffer = cache.get(key);
          if (!buffer || typeof buffer.then === "function") continue;
          const source = context.createBufferSource(), gain = context.createGain();
          source.buffer = buffer;
          const loop = !ONE_SHOT.has(key);
          source.loop = loop;
          if (loop && buffer.duration > 1) {
            source.loopStart = Math.min(.15, buffer.duration * .02);
            source.loopEnd = Math.max(source.loopStart + .2, buffer.duration - .12);
          }
          let energy = 0, count = 0, peak = 0;
          for (let channel = 0; channel < buffer.numberOfChannels; channel++) {
            const data = buffer.getChannelData(channel), stride = Math.max(1, Math.floor(data.length / 12000));
            for (let i = 0; i < data.length; i += stride) { const v = Math.abs(data[i]); energy += v * v; count++; peak = Math.max(peak, v); }
          }
          const rms = Math.sqrt(energy / Math.max(1, count));
          const normalized = Math.min(4, .16 / Math.max(.001, rms), .94 / Math.max(.001, peak));
          gain.gain.setValueAtTime(.0001, when);
          gain.gain.linearRampToValueAtTime(level * normalized, when + Math.min(.45, duration * .12));
          gain.gain.setValueAtTime(level * normalized, when + duration * .82);
          gain.gain.linearRampToValueAtTime(.0001, when + duration);
          source.connect(gain); gain.connect(destination);
          const offset = loop ? Math.min(buffer.duration * .3, Math.random() * Math.max(0, buffer.duration - .5)) : 0;
          source.start(when, offset);
          source.stop(when + duration + .03);
          started.push(source);
        }
        return started;
      }
    };
  }
  const CUE_LABELS={
    impact:"impactos o choques",skid:"neumáticos derrapando",animal:"rugidos de animales",
    dog:"ladridos",cat:"maullidos",horse:"relinchos o galopes",bus:"autobús",
    gym:"gimnasio",train:"tren",aircraft:"avión o helicóptero",insects:"insectos",
    fire:"fuego",pages:"pasar páginas",elevator:"elevador",cups:"tazas o vasos",
    cash:"caja registradora",laughter:"risas",school_bell:"timbre escolar",
    church_bell:"campanas de iglesia",phone:"teléfono",gunshot:"disparos",
    explosion:"explosiones",glass:"cristales rompiéndose",applause:"aplausos"
  };
  function unsupportedCues(cues){
    return [...new Set((cues||[]).filter(cue=>!assetKeys([cue]).length))];
  }
  async function verifyAssets(cues) {
    const unsupported=unsupportedCues(cues);
    if(unsupported.length){
      const labels=unsupported.map(cue=>CUE_LABELS[cue]||cue);
      throw new Error("Aún no hay grabaciones reales licenciadas para estos efectos: "+labels.join(", ")+". Se detuvo la producción antes de generar imágenes para no sustituirlos por pitidos ni ruido sintético.");
    }
    const keys=assetKeys(cues);
    const context=typeof OfflineAudioContext==="function"?new OfflineAudioContext(1,1,24000):null;
    if(keys.length&&!context)throw new Error("El navegador no puede validar los archivos de audio antes de producir.");
    const verified=[];
    for(const key of keys){
      const response=await fetch(ASSETS[key],{mode:"same-origin",cache:"force-cache"});
      if(!response.ok)throw new Error("Falta el archivo de audio '"+key+"' ("+response.status+"). No se generarán imágenes ni se iniciará un video sin los sonidos solicitados.");
      const bytes=await response.arrayBuffer();
      if(bytes.byteLength<2048)throw new Error("El archivo de audio '"+key+"' está vacío o incompleto.");
      try{await context.decodeAudioData(bytes.slice(0));}
      catch(error){throw new Error("El archivo de audio '"+key+"' no se puede decodificar: "+String(error?.message||error));}
      verified.push(key);
    }
    return {ok:true,keys:verified};
  }
  window.VSANaturalAudio = { load, verifyAssets, unsupportedCues, assetKeys, sources: ASSETS, version: "natural7" };
})();
