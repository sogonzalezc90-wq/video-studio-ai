(() => {
  "use strict";
  const RULES = [
    ["jump", /saltar|salta|salto|brinca|brincar|despega|aterriza/],
    ["run", /correr|corre|corriendo|huye|perseguir|galopa|trotar/],
    ["walk", /caminar|camina|caminando|andar|acercarse|alejarse|pasea/],
    ["fly", /volar|vuela|volando|aletea|aleteando/],
    ["swim", /nadar|nada|nadando|sumergirse|flota en el agua/],
    ["drive", /conducir|conduce|maneja|manejar|acelera|acelerar|rueda|carrera/],
    ["roll", /rodar|rueda|gira sobre|da vueltas/],
    ["turn", /girar|gira|voltear|voltea|se vuelve|rota|rotar/],
    ["wave", /saludar|saluda|despedirse|agita la mano/],
    ["point", /senalar|senala|apunta|indica/],
    ["reach", /alcanza|alcanzar|toma|tomar|agarra|sujeta|recoge|levanta/],
    ["open", /abre|abrir|despliega|desplegar/],
    ["close", /cierra|cerrar|pliega|plegar/],
    ["breathe", /respira|respirar|respiracion/],
    ["shake", /tiembla|temblar|sacude|sacudir/],
    ["float", /flota|flotar|suspende|suspendido/],
    ["blink", /parpadea|parpadear|guina/]
  ];
  function classify(text) {
    const value = String(text || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
    const normalized = RULES.find(([, pattern]) => pattern.test(value))?.[0] || "idle";
    return { action: normalized, sourceText: String(text || "") };
  }
  function delta(kind, partName, text, phase) {
    const wave = Math.sin(phase * Math.PI * 2);
    const name = String(partName || "").toLowerCase();
    const type = String(kind || "object").toLowerCase();
    const action = type === "vehicle" && /avanza/i.test(String(text || "")) ? "drive" : classify(text).action;
    const side = /left|izq|front|delanter|wheel|rueda/.test(name) ? 1 : -1;
    const isWheel = /wheel|rueda/.test(name);
    const isWing = /wing|ala/.test(name);
    const isFin = /fin|aleta/.test(name);
    const isTail = /tail|cola/.test(name);
    const isLimb = /leg|paw|arm|fore|shin|thigh|limb|pata|brazo|pierna|front|rear/.test(name);
    if (type === "vehicle" && isWheel) return action === "drive" || action === "run" || action === "roll" ? phase * Math.PI * 8 : 0;
    if (action === "jump") return isLimb ? wave * .55 * side : /body|torso/.test(name) ? Math.max(0, Math.sin(phase * Math.PI * 2)) * -.08 : 0;
    if (action === "run" || action === "walk") {
      if (isLimb) return wave * (action === "run" ? .72 : .38) * side;
      if (isTail) return wave * .22;
      if (isWing && type === "animal") return wave * .16;
      return 0;
    }
    if (action === "fly") return isWing ? wave * .62 : isTail ? wave * .18 : 0;
    if (action === "swim") return isFin || isLimb || isTail ? wave * .42 * side : 0;
    if (action === "drive" || action === "roll") return isWheel ? phase * Math.PI * 8 : /body|torso/.test(name) ? Math.sin(phase * Math.PI * 2) * .012 : 0;
    if (action === "turn") return /body|torso|head|fruit|object|core/.test(name) ? wave * .18 : 0;
    if (action === "wave") return /arm|hand|paw|wing/.test(name) ? wave * .75 : 0;
    if (action === "point" || action === "reach") return /arm|hand|paw|front/.test(name) ? -.42 : 0;
    if (action === "open" || action === "close") return /lid|door|mouth|jaw|arm|panel/.test(name) ? wave * .3 : 0;
    if (action === "breathe") return /body|torso|core/.test(name) ? wave * .025 : 0;
    if (action === "shake") return /body|torso|head|core/.test(name) ? wave * .07 : 0;
    if (action === "float") return /body|torso|core|leaf|petal/.test(name) ? wave * .025 : 0;
    if (action === "blink") return /eye|eyelid/.test(name) ? .12 : 0;
    return 0;
  }
  function rootMotion(kind, text, phase) {
    const value = String(text || "").toLowerCase().normalize("NFD").replace(/[\\u0300-\\u036f]/g, "");
    const type = String(kind || "object").toLowerCase();
    const action = type === "vehicle" && /avanza/i.test(value) ? "drive" : classify(value).action;
    const direction = /retrocede|hacia atras|se aleja|hacia la izquierda|a la izquierda/.test(value) ? -1 : 1;
    const p = Math.max(0, Math.min(1, Number(phase) || 0));
    const eased = p * p * (3 - 2 * p);
    if (action === "walk") return { x: direction * .10 * eased, y: 0, rotation: 0 };
    if (action === "run") return { x: direction * .20 * eased, y: -Math.abs(Math.sin(p * Math.PI * 4)) * .012, rotation: 0 };
    if (action === "drive") return { x: direction * .34 * eased, y: 0, rotation: 0 };
    if (action === "roll") return { x: direction * .22 * eased, y: 0, rotation: direction * Math.PI * 2 * p };
    if (action === "fly") return { x: direction * .14 * eased, y: -Math.sin(p * Math.PI) * .10, rotation: 0 };
    if (action === "swim") return { x: direction * .10 * eased, y: Math.sin(p * Math.PI * 4) * .018, rotation: 0 };
    if (action === "jump") return { x: 0, y: -Math.sin(p * Math.PI) * .15, rotation: 0 };
    if (action === "float") return { x: 0, y: -Math.sin(p * Math.PI * 2) * .035, rotation: 0 };
    return { x: 0, y: 0, rotation: 0 };
  }
  window.VSAActionMotion = { classify, delta, rootMotion, version: "action-map-cpu2" };
})();