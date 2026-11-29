const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");

const context = { window: {} };
vm.runInNewContext(fs.readFileSync("public/scene-engine.js", "utf8"), context);
const engine = context.window.VSASceneEngine;

test("parses scenes, shots and Spanish dialogue", () => {
  const result = engine.analyze([
    "ESCENA 1 — EL SUEÑO",
    "Duración: 40 segundos.",
    "TOMA 1.1 — Circuito al amanecer",
    "Los tres hermanos observan un automóvil en la pista.",
    "Kiyoshima: Desde niño soñé con correr ahí.",
    "TOMA 1.2 — La promesa",
    "Kashymoto: Algún día vamos a estar en esa pista."
  ].join("\n"));
  assert.equal(result.total, 1);
  assert.equal(result.shotsTotal, 2);
  assert.equal(result.hasDialogue, true);
  assert.equal(result.scenes[0].dialogues.length, 2);
  assert.ok(result.scenes[0].types.includes("car"));
});

test("image prompt protects a requested automobile from motorcycle substitution", () => {
  const prompt = engine.buildImagePrompt({
    title: "El primer automóvil",
    description: "Los tres hermanos trabajan para comprar un automóvil de carreras."
  });
  assert.match(prompt, /AUTOMÓVIL de cuatro ruedas/);
  assert.match(prompt, /NO mostrar motocicletas/i);
});

test("does not force a motorcycle when the story requests one", () => {
  const prompt = engine.buildImagePrompt({
    title: "La motocicleta",
    description: "Una motocicleta cruza la carretera."
  });
  assert.match(prompt, /una motocicleta/i);
});

test("keeps separate scenes and extracts duration in minutes", () => {
  const result = engine.analyze([
    "ESCENA 1 — TALLER",
    "Duración: 1 minuto.",
    "Kiyoshima repara un motor.",
    "ESCENA 2 — CIRCUITO",
    "Duración: 30 segundos.",
    "Los hermanos observan la pista."
  ].join("\n"));
  assert.equal(result.total, 2);
  assert.equal(result.scenes[0].duration, 60);
  assert.equal(result.scenes[1].duration, 30);
});

test("builds a 20-minute production plan in segments no longer than 15 seconds", () => {
  const analysis = engine.analyze([
    "ESCENA 1 — TALLER",
    "TOMA 1.1 — Reparación",
    "Kiyoshima repara el automóvil.",
    "TOMA 1.2 — Preparativos",
    "Los hermanos preparan las herramientas.",
    "ESCENA 2 — CIRCUITO",
    "TOMA 2.1 — La carrera",
    "El automóvil acelera en la pista."
  ].join("\n"));
  const plan = engine.buildProductionPlan(analysis, 1200, 15);
  assert.equal(plan.targetSeconds, 1200);
  assert.equal(plan.scenes, 2);
  assert.ok(plan.totalSegments > 2);
  assert.ok(plan.segments.every(segment => segment.durationSeconds <= 15));
  const total = plan.segments.reduce((sum, segment) => sum + segment.durationSeconds, 0);
  assert.equal(total, 1200);
  assert.equal(plan.segments[0].startSeconds, 0);
  assert.equal(plan.segments.at(-1).endSeconds, 1200);
});


test("includes visual prompts and dialogue while adding only explicitly parenthesized sound cues",()=>{
  const analysis=engine.analyze([
    "ESCENA 1 — LA CARRERA",
    "TOMA 1.1 — El automóvil acelera",
    "Un automóvil rojo acelera por el circuito al amanecer. (Motor acelerando). (Viento ambiental suave).",
    "Kiyoshima: ¡Vamos, tenemos que ganar!",
    "TOMA 1.2 — La frenada",
    "El automóvil frena antes de la curva."
  ].join("\n"));
  const plan=engine.buildProductionPlan(analysis,30,15);
  assert.equal(plan.totalSegments,2);
  const first=plan.segments[0];
  assert.match(first.visualPrompt,/automóvil/i);
  assert.equal(first.dialogues.length,1);
  assert.equal(first.dialogues[0].character,"Kiyoshima");
  assert.ok(first.audioCues.includes("engine"));
  assert.ok(first.audioCues.includes("wind"));
  assert.ok(!plan.segments[1].audioCues.includes("wind"));
  assert.equal(first.sceneIndex,0);
  assert.equal(first.shotIndex,0);
  assert.equal(first.endSeconds-first.startSeconds,15);
  assert.ok(plan.segments.every(segment=>segment.visualPrompt&&Array.isArray(segment.audioCues)));
});

test("adds recorded environmental beds only for explicitly directed supported locations",()=>{
  const examples=[
    ["Zoológico","Ambiente natural de zoológico","zoo"],
    ["Parque","Ambiente natural de parque","park"],
    ["Mercado","Ambiente natural de mercado","market"],
    ["Plaza comercial","Ambiente natural de plaza comercial","mall"],
    ["Cafetería","Ambiente natural de cafetería","cafe"],
    ["Restaurante","Ambiente natural de restaurante","restaurant"],
    ["Autódromo","Ambiente de autódromo","racetrack"],
    ["Calle","Ambiente urbano de calle","street"],
    ["Escuela","Ambiente natural de escuela","school"],
    ["Hotel","Ambiente discreto de recepción de hotel","hotel"],
    ["Autobús","Ambiente de autobús","ambiente_autobus"],
    ["Construcción","Ambiente de obra","construction"]
  ];
  examples.forEach(([location,direction,cue],index)=>{
    const quiet=engine.buildProductionPlan(engine.analyze([
      `ESCENA ${index+1} — ${location.toUpperCase()}`,
      `TOMA ${index+1}.1 — Actividad principal`,
      "Una persona observa el entorno."
    ].join("\n")),15,15);
    assert.deepEqual(Array.from(quiet.segments[0].audioCues),[],location+" must not trigger ambience automatically");
    const directed=engine.buildProductionPlan(engine.analyze([
      `ESCENA ${index+1} — ${location.toUpperCase()}`,
      `TOMA ${index+1}.1 — Actividad principal`,
      `Una persona observa el entorno. (${direction}).`
    ].join("\n")),15,15);
    assert.ok(directed.segments[0].audioCues.includes(cue),location+" should play only when parenthesized");
  });
});

test("recognizes explicit animal, medical, shopping, kitchen and transport sound directions",()=>{
  const result=engine.analyze([
    "ESCENA 1 — ZOOLÓGICO",
    "TOMA 1.1 — Los animales",
    "(Rugidos de animales y pájaros cantando).",
    "ESCENA 2 — CONSULTORIO",
    "TOMA 2.1 — Monitor",
    "(Monitor cardíaco emitiendo pitidos y alarma médica).",
    "ESCENA 3 — MERCADO",
    "TOMA 3.1 — Cobro",
    "(Caja registradora y carrito de compras).",
    "ESCENA 4 — RESTAURANTE",
    "TOMA 4.1 — Cocina",
    "(Chef friendo alimentos en sartén).",
    "ESCENA 5 — AEROPUERTO",
    "TOMA 5.1 — Despegue",
    "(Avión despegando y tren pasando)."
  ].join("\n"));
  const cues=result.scenes.flatMap(scene=>engine.buildProductionPlan({scenes:[scene],globalInstructions:""},15,15).segments[0].audioCues);
  ["animal","birds","medical","alarm","cash","shopping","frying","aircraft","train"].forEach(cue=>assert.ok(cues.includes(cue),cue+" should be available when explicitly directed"));
});

test("recognizes screenplay dialogue with em dash and narrated quotation forms", () => {
  const result = engine.analyze([
    "ESCENA 1 — CONVERSACIÓN",
    "TOMA 1.1 — Los hermanos hablan",
    "— Kiyoshima — «Tenemos que trabajar juntos.»",
    "Kashymoto dice: «¡Yo me encargo!»"
  ].join("\n"));
  assert.equal(result.hasDialogue, true);
  assert.equal(result.scenes[0].dialogues.length, 2);
  assert.equal(result.scenes[0].dialogues[0].character, "Kiyoshima");
  assert.equal(result.scenes[0].dialogues[1].character, "Kashymoto");
});

test("recognizes factory, home, office and transport scene locations", () => {
  const examples = [
    ["PLANTA INDUSTRIAL", "La fábrica opera con una línea de producción.", "factory"],
    ["CASA FAMILIAR", "Dos hermanos conversan en la sala de estar de su casa.", "home"],
    ["OFICINA", "Los empleados se reúnen en la sala de juntas de la oficina.", "office"],
    ["AEROPUERTO", "Los pasajeros esperan en la terminal aérea.", "airport"],
    ["ESTACIÓN", "El tren llega al andén de la estación.", "station"]
  ];
  examples.forEach(([title, description, expected], index) => {
    const result = engine.analyze([
      `ESCENA ${index + 1} — ${title}`,
      `TOMA ${index + 1}.1 — Entorno`,
      description
    ].join("\n"));
    assert.ok(result.scenes[0].types.includes(expected), expected + " location should be recognized");
  });
});

test("image prompts add architecture and props for different real-world locations", () => {
  const factory = engine.buildImagePrompt({
    title: "Línea de producción",
    description: "La escena ocurre en una planta industrial con una banda transportadora."
  });
  const home = engine.buildImagePrompt({
    title: "Conversación familiar",
    description: "Dos hermanos hablan en la sala de estar de su casa."
  });
  const hospital = engine.buildImagePrompt({
    title: "Habitación clínica",
    description: "Una paciente descansa en un hospital."
  });
  assert.match(factory, /ENTORNO INDUSTRIAL/);
  assert.match(factory, /bandas transportadoras/);
  assert.match(home, /ENTORNO DOMÉSTICO/);
  assert.match(home, /muebles, puertas, ventanas/);
  assert.match(hospital, /ENTORNO HOSPITALARIO/);
});

test("routes new explicit industrial, street, kitchen and hospital effects", () => {
  const result = engine.analyze([
    "ESCENA 1 — PLANTA INDUSTRIAL",
    "TOMA 1.1 — Producción",
    "La planta trabaja. (Ambiente de fábrica). (Motores de plantas de producción y banda transportadora).",
    "ESCENA 2 — CALLE",
    "TOMA 2.1 — Tráfico",
    "Los coches pasan. (Claxon de coche). (Sirenas de patrulla).",
    "ESCENA 3 — CAFETERÍA",
    "TOMA 3.1 — Cocina",
    "El barista prepara café. (Cafetera, ollas y cucharas, cubiertos, agua hirviendo, "
    + "friendo alimentos en una sartén, picar verduras).",
    "ESCENA 4 — HOSPITAL",
    "TOMA 4.1 — Monitor",
    "La paciente descansa. (Monitor cardíaco emitiendo pitidos)."
  ].join("\n"));
  const cues = result.scenes.flatMap(scene =>
    engine.buildProductionPlan({ scenes: [scene], globalInstructions: "" }, 15, 15).segments[0].audioCues
  );
  ["factory", "plant_motor", "honk", "siren", "coffee", "pots", "cutlery", "boiling", "frying", "chopping", "medical"].forEach(cue => {
    assert.ok(cues.includes(cue), cue + " should be generated from explicit parenthesized directions");
  });
});

test("exposes the current audio engine version", () => {
  assert.equal(engine.audioVersion, "20261129-contextual-audio7");
});

test("short-video engine loads recorded ambience and does not synthesize environmental noise", () => {
  const source = fs.readFileSync("public/scene-engine.js", "utf8");
  assert.match(source, /function addMusicPluck/);
  assert.match(source, /async function buildAudio/);
  assert.match(source, /await window\.VSANaturalAudio\.load/);
  assert.match(source, /natural\.play\(master,cue,when,len,scene\.dialogues\?\.length \? \.55 : \.72\)/);
  assert.match(source, /compressor\.threshold\.value=-12/);
  assert.match(source, /audioVersion:"20261129-contextual-audio7"/);
  assert.doesNotMatch(source, /if\(s\.types\.includes\("rain"\)\)noise/);
});

test("natural sound library exposes real recorded files for expanded scene cues", () => {
  const library = fs.readFileSync("public/natural-audio.js", "utf8");
  ["rain", "cafe", "engine", "city", "footsteps", "factory", "plant_engine",
   "pots", "cutlery", "car_horn", "coffee", "boiling", "frying", "chopping", "siren", "alarm", "medical"].forEach(asset => {
    assert.ok(library.includes(asset + ": \"/audio/"), asset + " recording should be available");
  });
  ["plant_motor", "honk", "siren", "ollas", "cubiertos",
   "cafetera", "boiling", "frying", "chopping", "monitor_cardiaco", "alarm"].forEach(cue => {
    assert.ok(library.includes(cue + ":"), cue + " should map to a recorded asset");
  });
  assert.match(library, /plant_motor:\["plant_engine"\]/);
  assert.match(library, /honk:\["car_horn"\]/);
  assert.match(library, /alarm:\["alarm"\]/);
  assert.match(library, /medical:\["medical"\]/);
  assert.match(library, /decodeAudioData/);
});
