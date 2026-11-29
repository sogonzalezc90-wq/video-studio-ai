"""Scene-aware, local Spanish audio pipeline for VIDEO STUDIO AI.

Creates a scene timeline, stable per-character TTS identities, original
procedural music, and real recorded ambience plus contextual SFX with FFmpeg. Dialogue is
spoken only when the prompt contains explicit character-attributed lines.
"""
import json
import os
import pathlib
import re
import subprocess
import sys
import tempfile
import urllib.request

WORK_ROOT = pathlib.Path("/kaggle/working")
ROOT = (WORK_ROOT if WORK_ROOT.exists() else pathlib.Path(tempfile.gettempdir())) / "video_studio_audio"
VOICE_DIR = ROOT / "voices"
VOICE_SPECS = {
    "claude": {
        "model": "es_MX-claude-high.onnx",
        "base": "https://huggingface.co/rhasspy/piper-voices/resolve/v1.0.0/es/es_MX/claude/high",
        "pitch": 1.00,
    },
    "ald": {
        "model": "es_MX-ald-medium.onnx",
        "base": "https://huggingface.co/rhasspy/piper-voices/resolve/v1.0.0/es/es_MX/ald/medium",
        "pitch": 1.00,
    },
}
NATURAL_AUDIO_SOURCES = {
    "rain": "https://upload.wikimedia.org/wikipedia/commons/3/3d/Rain.ogg",
    "forest": "https://upload.wikimedia.org/wikipedia/commons/7/75/Birdsong_mild_sunny_day.ogg",
    "birds": "https://upload.wikimedia.org/wikipedia/commons/3/38/Birds_forest.ogg",
    "footsteps": "https://upload.wikimedia.org/wikipedia/commons/1/10/Forest_track.ogg",
    "cafe": "https://upload.wikimedia.org/wikipedia/commons/5/54/Cafe_ambiance.ogg",
    "city": "https://upload.wikimedia.org/wikipedia/commons/5/5d/Sunday_in_the_city_street_noise1.ogg",
    "engine": "https://upload.wikimedia.org/wikipedia/commons/9/98/Maserati_GranTurismo_S_Exhaust.ogg",
    "workshop": "https://upload.wikimedia.org/wikipedia/commons/d/d2/Mowing_and_sawing_etc.ogg",
    "door": "https://upload.wikimedia.org/wikipedia/commons/7/74/Door_handle_creaking.ogg",
    "water": "https://upload.wikimedia.org/wikipedia/commons/2/26/Flowing-water-100019.ogg",
    "factory": "https://upload.wikimedia.org/wikipedia/commons/4/40/WWS_Conveyorbelt.ogg",
    "plant_engine": "https://upload.wikimedia.org/wikipedia/commons/3/31/WWS_H.C.rstedenginerunning.ogg",
    "pots": "https://upload.wikimedia.org/wikipedia/commons/e/e1/Metal_pot_and_lid_percu.ogg",
    "cutlery": "https://upload.wikimedia.org/wikipedia/commons/8/87/Cutlery_on_table.ogg",
    "car_horn": "https://upload.wikimedia.org/wikipedia/commons/8/8c/Car_Horn.wav",
    "coffee": "https://upload.wikimedia.org/wikipedia/commons/d/d7/Espresso_machine.ogg",
    "boiling": "https://upload.wikimedia.org/wikipedia/commons/9/9c/Boiling_lentils.ogg",
    "frying": "https://upload.wikimedia.org/wikipedia/commons/4/4e/Frying_fries_going_in_and_out_of_oil.ogg",
    "chopping": "https://upload.wikimedia.org/wikipedia/commons/4/4f/Chopping_leeks.ogg",
    "siren": "https://upload.wikimedia.org/wikipedia/commons/a/ae/American_police_siren_i.ogg",
    "alarm": "https://upload.wikimedia.org/wikipedia/commons/8/81/Alarm_or_siren.ogg",
    "medical": "https://upload.wikimedia.org/wikipedia/commons/8/81/Heart_Monitor_Beep--freesound.org.oga",
}
NATURAL_AUDIO_FILES = {name: name + ".ogg" for name in NATURAL_AUDIO_SOURCES}
NATURAL_AUDIO_FILES["car_horn"] = "car_horn.wav"
NATURAL_AUDIO_CREDITS = {
    "city": {"title": "Sunday in the city street noise", "author": "cori", "license": "Public domain", "source": "https://commons.wikimedia.org/wiki/File:Sunday_in_the_city_street_noise1.ogg"},
    "engine": {"title": "Maserati GranTurismo S Exhaust", "author": "lmartins", "license": "CC BY 4.0", "source": "https://commons.wikimedia.org/wiki/File:Maserati_GranTurismo_S_Exhaust.ogg"},
    "plant_engine": {"title": "WWS H.C. Ørsted power plant engine running", "author": "Work With Sounds / Torsten Nilsson", "license": "CC BY 4.0", "source": "https://commons.wikimedia.org/wiki/File:WWS_H.C.rstedenginerunning.ogg"},
    "factory": {"title": "WWS Conveyorbelt", "author": "Konrad Gutkowski / Work With Sounds", "license": "CC BY 4.0", "source": "https://commons.wikimedia.org/wiki/File:WWS_Conveyorbelt.ogg"},
    "pots": {"title": "Metal pot and lid percu", "author": "stilgar", "license": "Public domain", "source": "https://commons.wikimedia.org/wiki/File:Metal_pot_and_lid_percu.ogg"},
    "cutlery": {"title": "Cutlery on table", "author": "thore", "license": "Public domain", "source": "https://commons.wikimedia.org/wiki/File:Cutlery_on_table.ogg"},
    "car_horn": {"title": "Car Horn", "author": "15HPanska_Ruttner_Jan", "license": "CC0 1.0", "source": "https://commons.wikimedia.org/wiki/File:Car_Horn.wav"},
    "coffee": {"title": "Espresso machine", "author": "hugh", "license": "Public domain", "source": "https://commons.wikimedia.org/wiki/File:Espresso_machine.ogg"},
    "boiling": {"title": "Boiling lentils", "author": "hugh", "license": "Public domain", "source": "https://commons.wikimedia.org/wiki/File:Boiling_lentils.ogg"},
    "frying": {"title": "Frying fries going in and out of oil", "author": "ezwa", "license": "Public domain", "source": "https://commons.wikimedia.org/wiki/File:Frying_fries_going_in_and_out_of_oil.ogg"},
    "chopping": {"title": "Chopping leeks", "author": "hugh", "license": "Public domain", "source": "https://commons.wikimedia.org/wiki/File:Chopping_leeks.ogg"},
    "siren": {"title": "American police siren in Washington DC", "author": "lezer", "license": "Public domain", "source": "https://commons.wikimedia.org/wiki/File:American_police_siren_i.ogg"},
    "alarm": {"title": "Alarm or siren", "author": "stephan", "license": "Public domain", "source": "https://commons.wikimedia.org/wiki/File:Alarm_or_siren.ogg"},
    "medical": {"title": "Heart Monitor Beep", "author": "samfk360", "license": "CC0 1.0", "source": "https://commons.wikimedia.org/wiki/File:Heart_Monitor_Beep--freesound.org.oga"},
}
NATURAL_AUDIO_BASE_URL = os.environ.get("VSA_NATURAL_AUDIO_BASE_URL", "https://video-studio-ai.pages.dev/audio")
USED_AUDIO_ASSETS = set()
AMBIENCE_ASSETS = {
    "rain": ("rain",), "wind": ("forest",), "forest": ("forest", "birds"),
    "footsteps": ("footsteps",),
    "race": ("engine",), "engine": ("engine",), "city": ("city",),
    "bus": ("city",),
    "cafe": ("cafe",), "market": ("cafe",), "mall": ("cafe",),
    "restaurant": ("cafe",), "school": ("cafe",), "hotel": ("cafe",),
    "crowd": ("cafe",), "zoo": ("forest", "birds"), "park": ("forest", "birds"),
    "farm": ("forest", "birds"),
    "construction": ("workshop",), "workshop": ("workshop",),
    "factory": ("factory",), "plant": ("factory",), "industrial": ("factory",),
    "river": ("water",), "water": ("water",),
}

def _natural_audio_file(name):
    if name not in NATURAL_AUDIO_FILES:
        raise ValueError("No hay una grabación natural registrada para: " + str(name))
    folder = ROOT / "natural_audio"
    folder.mkdir(parents=True, exist_ok=True)
    target = folder / NATURAL_AUDIO_FILES[name]
    if not target.exists() or target.stat().st_size < 2048:
        urls = []
        if NATURAL_AUDIO_BASE_URL:
            urls.append(NATURAL_AUDIO_BASE_URL.rstrip("/") + "/" + NATURAL_AUDIO_FILES[name])
        if name in NATURAL_AUDIO_SOURCES and NATURAL_AUDIO_SOURCES[name] not in urls:
            urls.append(NATURAL_AUDIO_SOURCES[name])
        last_error = None
        for source_url in urls:
            try:
                request = urllib.request.Request(
                    source_url,
                    headers={"User-Agent": "Mozilla/5.0 (compatible; VIDEO-STUDIO-AI/1.0)", "Accept": "audio/ogg,audio/wav,application/octet-stream,*/*"},
                )
                with urllib.request.urlopen(request, timeout=90) as response:
                    data = response.read()
                    content_type = response.headers.get_content_type().lower()
                if content_type in ("text/html", "application/json") or data[:64].lstrip().lower().startswith((b"<!doctype html", b"<html")):
                    raise ValueError("El servidor devolvió una página web, no un archivo de audio.")
                if len(data) < 2048:
                    raise ValueError("El archivo de audio descargado está incompleto.")
                target.write_bytes(data)
                last_error = None
                break
            except Exception as exc:
                last_error = exc
                target.unlink(missing_ok=True)
        if last_error is not None:
            raise RuntimeError("No se pudo descargar el audio natural " + name + ". No se sustituirá por ruido sintético.") from last_error
    if target.stat().st_size < 2048:
        raise RuntimeError("La grabación natural " + name + " está incompleta.")
    USED_AUDIO_ASSETS.add(name)
    return target

SCENE_HEADING = re.compile(
    r"(?im)^\s*(?:(?:\d+\.\s*)?(?:GUION[^\n]*?—\s*)?(?:ESCENA|SCENE)\s*\d*\s*[:.\-—].*|"
    r"(?:TOMA|TAKE)\s+\d+(?:\.\d+)?\s*[—:.-]?.*|"
    r"(?:INT\.|EXT\.|INT/EXT\.)\s+.*)$"
)
SPEAKER_LINE = re.compile(
    r"(?m)^\s*([A-ZÁÉÍÓÚÑ][\wÁÉÍÓÚÑáéíóúñ -]{1,35}?)"
    r"(?:\s*\([^)]{1,50}\))?\s*:\s*(.+?)\s*$"
)
ATTRIBUTED_QUOTE = re.compile(
    r"(?is)\b([A-ZÁÉÍÓÚÑ][\wÁÉÍÓÚÑáéíóúñ -]{1,35})\s+"
    r"(?:dice|dijo|responde|respondió|pregunta|preguntó|exclama|murmura|susurra)"
    r"\s*[:,]?\s*[«“\"]([^»”\"]{2,700})[»”\"]"
)

def _run(args):
    return subprocess.run([str(x) for x in args], check=True, capture_output=True, text=True)

def _ensure_models():
    VOICE_DIR.mkdir(parents=True, exist_ok=True)
    for spec in VOICE_SPECS.values():
        model = VOICE_DIR / spec["model"]
        config = pathlib.Path(str(model) + ".json")
        for path, name in ((model, spec["model"]), (config, spec["model"] + ".json")):
            if not path.exists() or path.stat().st_size < 1000:
                urllib.request.urlretrieve(spec["base"] + "/" + name, path)
    try:
        from piper import PiperVoice
    except ImportError:
        _run([sys.executable, "-m", "pip", "install", "--quiet", "piper-tts==1.8.0"])
        from piper import PiperVoice
    return {
        key: PiperVoice.load(str(VOICE_DIR / spec["model"]))
        for key, spec in VOICE_SPECS.items()
    }

def _split_scenes(prompt, duration):
    text = (prompt or "").strip()
    if not text:
        raise ValueError("El prompt está vacío; no se puede construir la banda sonora.")
    matches = list(SCENE_HEADING.finditer(text))
    blocks = []
    if matches:
        for i, match in enumerate(matches):
            end = matches[i + 1].start() if i + 1 < len(matches) else len(text)
            block = text[match.start():end].strip()
            if block:
                blocks.append(block)
        preamble = text[:matches[0].start()].strip()
        if preamble:
            blocks.insert(0, preamble)
    else:
        blocks = [p.strip() for p in re.split(r"\n\s*\n+", text) if p.strip()]
    if not blocks:
        sentences = re.split(r"(?<=[.!?])\s+", text)
        blocks = [" ".join(sentences[i:i + 4]) for i in range(0, len(sentences), 4)]
    if len(blocks) > 80:
        # Keep a manageable scene timeline; merge the tail rather than dropping story content.
        head = blocks[:79]
        head.append(" ".join(blocks[79:]))
        blocks = head
    weights = [max(1, len(re.findall(r"\w+", b))) for b in blocks]
    total = sum(weights)
    result, cursor = [], 0.0
    for index, (block, weight) in enumerate(zip(blocks, weights)):
        scene_duration = duration - cursor if index == len(blocks) - 1 else duration * weight / total
        result.append({
            "index": index,
            "text": block,
            "start": cursor,
            "duration": max(0.05, scene_duration),
            "dialogues": _extract_dialogues(block),
            "mood": _mood(block),
            "ambience": _ambience(block),
            "effects": _effects(block),
        })
        cursor += scene_duration
    return result

AUDIO_CUE_PATTERNS = {
    "engine": ("motor", "motores", "motor de coche", "motor de automóvil", "motor de automovil", "encendido", "encender", "acelerando", "aceleración", "aceleracion", "revoluciones", "cambios de velocidad"),
    "plant_motor": ("motor industrial", "motores industriales", "motor de planta", "motores de planta", "motores de plantas", "motores de plantas de producción", "motores de plantas de produccion", "maquinaria industrial", "banda transportadora", "línea de producción", "linea de produccion"),
    "honk": ("claxon", "cláxon", "bocina", "bocina de coche", "bocina de automóvil", "bocina de automovil"),
    "siren": ("sirenas de patrulla", "sirena de patrulla", "sirenas de ambulancia", "sirena de ambulancia"),
    "skid": ("neumáticos derrapando", "neumaticos derrapando", "llantas derrapando", "derrape", "derrapando"),
    "footsteps": ("pasos", "pisadas", "caminando", "corriendo"),
    "door": ("puerta", "portazo"),
    "impact": ("frenazo", "frenada", "impacto", "choque", "golpe"),
    "tools": ("herramientas", "compresor", "soldadura", "taladro", "llave inglesa", "martillo"),
    "crowd": ("multitud", "público", "publico", "gritos de espectadores", "ambiente de espectadores"),
    "gunshot": ("disparos", "disparo"),
    "explosion": ("explosión", "explosion", "detonación", "detonacion"),
    "glass": ("cristales rompiéndose", "cristales rotos", "vidrios rompiéndose", "vidrio rompiéndose"),
    "phone": ("teléfono sonando", "celular sonando", "timbre del teléfono"),
    "alarm": ("sirenas", "sirena", "alarma"),
    "water": ("agua salpicando", "chapoteo", "olas", "agua corriendo"),
    "applause": ("aplausos", "ovación", "ovacion"),
    "animal": ("rugido", "animales"),
    "birds": ("pájaros", "pajaros", "aves cantando", "canto de aves"),
    "dog": ("ladridos", "perro ladrando"),
    "cat": ("maullido", "gato maullando"),
    "horse": ("relincho", "caballo galopando", "galope"),
    "cups": ("cubiertos", "platos", "tazas", "vasos chocando"),
    "pots": ("ollas", "olla", "cacerola", "tapa de olla", "golpes de olla", "ollas y cucharas"),
    "cutlery": ("cucharas", "cuchara", "cubiertos", "tenedores", "cuchillo", "platos y cubiertos"),
    "coffee": ("cafetera", "máquina de café", "maquina de cafe", "espresso", "molino de café", "molino de cafe"),
    "boiling": ("agua hirviendo", "hervir agua", "agua en ebullición", "agua en ebullicion", "hervir"),
    "frying": ("freír", "freir", "friendo", "sartén", "sarten", "aceite hirviendo", "freidora"),
    "chopping": ("picar verduras", "cortar verduras", "cortar cebolla", "picar cebolla", "cuchillo cortando", "tabla de cortar"),
    "laughter": ("risas", "carcajadas"),
    "cash_register": ("caja registradora", "cobro"),
    "shopping_cart": ("carrito de compras",),
    "medical_beep": ("monitor cardíaco", "monitor cardiaco", "pitidos médicos"),
    "train": ("tren pasando", "tren frenando", "metro"),
    "aircraft": ("avión", "helicóptero", "helicoptero"),
    "cooking": ("cocinando", "preparando alimentos", "preparando la comida"),
    "insects": ("grillos", "cigarras", "insectos"),
    "fire": ("fuego crepitando", "fogata", "llamas"),
    "pages": ("pasar páginas", "pasar paginas", "hojas"),
    "school_bell": ("timbre escolar",),
    "elevator": ("elevador", "ascensor"),
    "bus": ("autobús", "autobus"),
    "construction": ("maquinaria de construcción", "excavadora", "martillo neumático"),
    "gym": ("pesas", "mancuernas"),
    "church_bell": ("campanadas", "campanas de iglesia"),
}

def _scene_audio_directives(block, scene_duration):
    """Read only parenthesized production directions; never infer a generic bed."""
    directives = re.findall(r"\(([^()]{2,500})\)", block or "")
    music_mood = None
    ambience = []
    events = []
    effect_map = {
        "lluvia": "rain", "llovizna": "rain", "tormenta": "rain",
        "viento": "wind", "brisa": "wind", "pájaros": "birds", "pajaros": "birds",
        "aves": "birds",
        "ambiente natural de bosque": "forest", "ambiente de bosque": "forest",
        "ambiente natural de cafetería": "cafe", "ambiente de cafetería": "cafe",
        "ambiente natural de restaurante": "restaurant", "ambiente de restaurante": "restaurant",
        "ambiente natural de mercado": "market", "ambiente de mercado": "market",
        "ambiente natural de plaza comercial": "mall", "ambiente de plaza comercial": "mall",
        "ambiente urbano de calle": "city", "ambiente de calle": "city",
        "ambiente de tráfico": "city", "ambiente de trafico": "city",
        "ambiente de taller": "workshop", "ambiente de autódromo": "race",
        "ambiente de autodromo": "race", "ambiente de pista de carreras": "race",
        "ambiente natural de parque": "park", "ambiente de parque": "park",
        "ambiente de granja": "farm", "ambiente de río": "river", "ambiente de rio": "river",
        "ambiente de agua": "water",
        "ambiente natural de zoológico": "zoo", "ambiente de zoológico": "zoo",
        "ambiente natural de escuela": "school", "ambiente de escuela": "school",
        "ambiente discreto de recepción de hotel": "hotel", "ambiente de hotel": "hotel",
        "ambiente de autobús": "bus", "ambiente de autobus": "bus",
        "ambiente de obra": "construction",
        "ambiente de fábrica": "factory", "ambiente de fabrica": "factory",
        "ambiente de planta industrial": "factory", "ambiente de planta de producción": "factory",
        "ambiente de planta de produccion": "factory", "ambiente de línea de producción": "factory",
        "ambiente de linea de produccion": "factory",
    }
    for directive_index, directive in enumerate(directives):
        low = directive.lower()
        if any(word in low for word in ("sin música", "sin musica", "no music")):
            music_mood = None
        elif any(word in low for word in ("música", "musica", "banda sonora", "score")):
            if any(word in low for word in ("suspenso", "suspense", "misterio", "tensión", "tension")):
                music_mood = "suspense"
            elif any(word in low for word in ("acción", "accion", "persecución", "persecucion", "adrenalina")):
                music_mood = "action"
            elif any(word in low for word in ("dramática", "dramatica", "triste", "melancólica", "melancolica")):
                music_mood = "sad"
            elif any(word in low for word in ("romántica", "romantica", "romance")):
                music_mood = "romantic"
            elif any(word in low for word in ("alegre", "comedia", "ligera", "divertida")):
                music_mood = "warm"
            elif any(word in low for word in ("aventura", "épica", "epica")):
                music_mood = "adventure"
            else:
                music_mood = "neutral"
        if any(word in low for word in ("sin efectos", "sin sonido", "sin sonidos", "silencio ambiental", "silencio total", "silencio absoluto")):
            continue
        for phrase, name in effect_map.items():
            if phrase in low and name not in ambience:
                ambience.append(name)
        cue_hits = []
        for name, phrases in AUDIO_CUE_PATTERNS.items():
            positions = [low.find(phrase) for phrase in phrases if phrase in low]
            if positions:
                cue_hits.append((min(positions), name))
        if any(name == "plant_motor" for _, name in cue_hits):
            cue_hits = [(position, name) for position, name in cue_hits if name != "engine"]
        if any(name == "siren" for _, name in cue_hits):
            cue_hits = [(position, name) for position, name in cue_hits if name != "alarm"]
        for phrase_position, name in sorted(cue_hits):
            if name == "birds" and "birds" in ambience:
                continue
            if any(event["name"] == name for event in events):
                continue
            directive_position = (directive_index + phrase_position / max(1, len(low))) / max(1, len(directives))
            events.append({
                "name": name,
                "position_ratio": directive_position,
                "duration_seconds": min(3.5, max(0.5, scene_duration * 0.55)),
            })
    for event in sorted(events, key=lambda item: item.get("position_ratio", 0)):
        ratio = min(0.9, max(0.1, float(event.pop("position_ratio", 0.1))))
        event["local_position_seconds"] = min(max(0.0, scene_duration * ratio), max(0.0, scene_duration - 0.05))
        event["duration_seconds"] = min(event["duration_seconds"], max(0.05, scene_duration - event["local_position_seconds"]))
    return music_mood, ambience, events

def _extract_dialogues(text):
    lines = []
    for match in SPEAKER_LINE.finditer(text):
        speaker = re.sub(r"\s+", " ", match.group(1)).strip(" -")
        utterance = re.sub(r"\s+", " ", match.group(2)).strip()
        utterance = utterance.strip("“”«»\"'")
        low_speaker = speaker.lower()
        low_utterance = utterance.lower()
        ignored_labels = {"escena", "scene", "int", "ext", "descripción", "descripcion", "prompt", "estilo", "duración", "duracion", "resolución", "resolucion", "personajes", "diálogo", "dialogo"}
        biography_markers = ("años de edad", "años, ", "cabello", "vestuario", "personaje", "descripción", "descripcion", "estatura", "complexión", "complexion", "years old", "short black hair", "denim jacket", "wearing ", "character description", "tall serious man")
        is_heading = low_speaker.startswith(("escena", "scene", "int.", "ext.", "toma"))
        if (low_speaker not in ignored_labels and not is_heading and len(utterance) >= 2
                and len(utterance) <= 260
                and not any(marker in low_utterance for marker in biography_markers)
                and not utterance.startswith(("http", "www."))):
            lines.append({"speaker": speaker, "text": utterance})
    # Screenplay notation used in the web app: "Diálogo: NAME (voice): «spoken line»".
    prefixed = re.compile(
        r"(?im)^\s*(?:diálogo|dialogo)\s*:\s*"
        r"([A-ZÁÉÍÓÚÑ][\wÁÉÍÓÚÑáéíóúñ -]{1,35}?)"
        r"(?:\s*\([^)]{1,100}\))?\s*:\s*[«“\"']?([^»”\"'\n]{2,700})[»”\"']?\s*[.!?…]?\s*$"
    )
    for match in prefixed.finditer(text):
        speaker = re.sub(r"\s+", " ", match.group(1)).strip()
        utterance = re.sub(r"\s+", " ", match.group(2)).strip()
        if utterance and utterance.lower() not in {"sin diálogo", "sin dialogo"}:
            lines.append({"speaker": speaker, "text": utterance})
    for match in ATTRIBUTED_QUOTE.finditer(text):
        speaker = re.sub(r"\s+", " ", match.group(1)).strip()
        utterance = re.sub(r"\s+", " ", match.group(2)).strip()
        if not any(x["speaker"].lower() == speaker.lower() and x["text"] == utterance for x in lines):
            lines.append({"speaker": speaker, "text": utterance})
    # Also accept quoted dialogue when the character name is immediately before it.
    for match in re.finditer(r"(?m)^\s*([A-ZÁÉÍÓÚÑ][\wÁÉÍÓÚÑáéíóúñ -]{1,35})\s*[—-]\s*[«“\"]([^»”\"]{2,700})[»”\"]", text):
        lines.append({"speaker": match.group(1).strip(), "text": re.sub(r"\s+", " ", match.group(2)).strip()})
    unique, seen = [], set()
    for item in lines:
        key = (item["speaker"].lower(), item["text"].lower())
        if key not in seen:
            seen.add(key)
            unique.append(item)
    return unique[:40]

def _mood(text):
    t = text.lower()
    if any(k in t for k in ("persecución", "carrera", "pelea", "explosión", "huida", "acción", "adrenalina")):
        return "action"
    if any(k in t for k in ("miedo", "misterio", "suspenso", "amenaza", "peligro", "oscuro", "secreto")):
        return "suspense"
    if any(k in t for k in ("triste", "pérdida", "llora", "despedida", "soledad", "dolor")):
        return "sad"
    if any(k in t for k in ("broma", "bromas", "risas", "ríe", "humor", "comedia", "divertido")):
        return "comedy"
    if any(k in t for k in ("romance", "romántico", "romántica", "beso", "enamorados", "pareja")):
        return "romantic"
    if any(k in t for k in ("viaje", "expedición", "explora", "aventura", "descubre", "mundo desconocido")):
        return "adventure"
    if any(k in t for k in ("familia", "hermanos", "amistad", "amor", "esperanza", "atardecer", "alegría")):
        return "warm"
    return "neutral"

def _ambience(text):
    t = text.lower()
    found = []
    rules = {
        "rain": ("lluvia", "llueve", "tormenta", "charcos", "llovizna", "trueno", "relámpago", "relampago", "rain"),
        "wind": ("viento", "ventoso", "ráfaga", "rafaga", "brisa", "ventisca", "wind"),
        "zoo": ("zoológico", "zoologico", "zoo", "safari", "aviario", "recinto animal", "fauna silvestre", "jaula"),
        "clinic": ("consultorio", "clínica", "clinica", "hospital", "urgencias", "enfermería", "enfermeria", "sala de espera", "quirófano", "quirofano"),
        "home": ("casa", "hogar", "sala de estar", "sala familiar", "dormitorio", "vivienda", "cocina doméstica", "cocina domestica"),
        "factory": ("fábrica", "fabrica", "planta industrial", "planta de producción", "planta de produccion", "línea de producción", "linea de produccion", "nave industrial"),
        "market": ("mercado", "tianguis", "puesto", "vendedor", "vendedora", "central de abasto", "pasillo de mercado"),
        "mall": ("plaza comercial", "centro comercial", "mall", "tienda departamental", "patio de comidas", "escaleras eléctricas", "escaleras electricas"),
        "restaurant": ("restaurante", "comensales", "mesero", "mesera", "chef", "comedor"),
        "cafe": ("café", "cafe", "cafetería", "cafeteria", "terraza de café", "barista", "máquina de espresso", "maquina de espresso"),
        "race": ("autódromo", "autodromo", "carrera", "circuito", "pista de carreras", "boxes", "parrilla de salida", "pit lane", "motor", "automóvil", "automovil", "auto", "coche", "carro"),
        "city": ("ciudad", "calle", "tráfico", "trafico", "avenida", "boulevard", "semáforo", "semaforo", "cruce peatonal"),
        "library": ("biblioteca", "librería", "libreria", "sala de lectura", "archivo"),
        "school": ("escuela", "colegio", "salón de clases", "salon de clases", "aula", "recreo", "patio escolar"),
        "museum": ("museo", "galería", "galeria", "exposición", "exposicion", "sala de exhibición", "sala de exhibicion"),
        "hotel": ("hotel", "recepción", "recepcion", "lobby", "vestíbulo", "vestibulo", "elevador", "ascensor"),
        "church": ("iglesia", "templo", "catedral", "campanario", "misa"),
        "park": ("parque", "jardín público", "jardin publico", "columpio", "juegos infantiles"),
        "pool": ("alberca", "piscina", "chapoteadero", "natación", "natacion"),
        "bus": ("autobús", "autobus", "camión urbano", "camion urbano", "terminal de autobuses", "parada de autobús", "parada de autobus"),
        "construction": ("construcción", "construccion", "obra", "maquinaria pesada", "excavadora", "taladro", "demolición", "demolicion"),
        "theater": ("teatro", "cine", "sala de cine", "escenario", "butacas", "proyección", "proyeccion"),
        "gym": ("gimnasio", "pesas", "mancuernas", "caminadora", "entrenamiento"),
        "kitchen": ("cocina", "cocinero", "cocinera", "freír", "freir", "sartén", "sarten", "hervir", "horno", "parrilla"),
        "forest": ("bosque", "árboles", "arboles", "selva", "pájaros", "pajaros", "birds"),
        "workshop": ("taller", "mecánico", "mecanico", "herramientas", "garaje", "garage"),
        "indoor": ("habitación", "habitacion", "oficina", "interior", "sala", "consultorio"),
        "night": ("noche", "madrugada", "medianoche"),
        "ocean": ("mar", "océano", "oceano", "olas", "playa", "costa", "marea"),
        "river": ("río", "rio", "arroyo", "cascada", "catarata", "corriente de agua"),
        "fire": ("fuego", "fogata", "hoguera", "chimenea", "incendio", "llamas"),
        "stadium": ("estadio", "gradas", "afición", "aficion", "partido", "cancha", "público", "publico"),
        "subway": ("metro", "estación", "estacion", "tren", "andén", "anden", "ferrocarril"),
        "airport": ("aeropuerto", "avión", "avion", "terminal aérea", "terminal aerea", "despegue", "aterrizaje"),
        "office": ("oficina", "computadora", "teclado", "reunión", "reunion"),
        "farm": ("granja", "rancho", "corral", "caballos", "vacas", "gallinas"),
        "space": ("espacio exterior", "nave espacial", "estación espacial", "estacion espacial", "planeta"),
        "insects": ("grillos", "cigarras", "insectos", "chicharras"),
    }
    for name, words in rules.items():
        if any(word in t for word in words):
            found.append(name)
    return found or ["quiet"]

def _effects(text):
    t = text.lower()
    found = []
    rules = {
        "engine": ("motor", "acelera", "aceleración", "aceleracion", "arranca el auto", "arranca el coche", "revoluciones"),
        "footsteps": ("camina", "corre", "pasos", "pisadas", "huye"),
        "door": ("abre la puerta", "cierra la puerta", "portazo", "puerta se abre", "puerta se cierra", "se cierra una puerta"),
        "impact": ("golpe", "choque", "impacto", "cae al suelo", "explosión", "explosion"),
        "tools": ("soldar", "llave inglesa", "martillo", "herramienta", "repara el motor"),
        "crowd": ("público", "publico", "multitud", "aplausos", "gradas", "estadio lleno", "clientes", "compradores"),
        "gunshot": ("disparo", "disparos", "pistola", "rifle", "arma de fuego"),
        "explosion": ("explosión", "explosion", "detonación", "detonacion", "estalla"),
        "glass": ("cristal", "vidrio", "ventana rota", "rompe el vaso"),
        "phone": ("teléfono", "telefono", "celular", "timbre del móvil", "llamada entrante"),
        "alarm": ("alarma", "sirena", "alerta", "evacuación", "evacuacion"),
        "water": ("salpica", "chapotea", "zambulle", "sumergirse", "salto al agua"),
        "applause": ("ovación", "ovacion", "aplaude", "aplausos"),
        "animal": ("rugido", "león", "leon", "tigre", "elefante", "mono", "monos", "jirafa", "cebra", "oso", "lobo", "foca", "delfín", "delfin"),
        "birds": ("ave", "aves", "pájaro", "pajaro", "pájaros", "pajaros", "loro", "guacamaya", "flamenco", "pingüino", "pinguino", "gaviota"),
        "dog": ("perro", "perros", "ladrido", "ladra", "ladran"),
        "cat": ("gato", "gata", "gatito", "maullido", "maúlla", "maulla"),
        "horse": ("caballo", "caballos", "relincho", "relincha", "galope", "galopa"),
        "cups": ("taza", "tazas", "vaso", "vasos", "copa", "copas", "brindis", "cubiertos", "platos", "loza"),
        "laughter": ("risas", "riendo", "carcajada", "carcajadas"),
        "cash_register": ("caja registradora", "cobrar", "cobro", "terminal bancaria", "escáner", "escaner", "código de barras", "codigo de barras"),
        "shopping_cart": ("carrito", "carritos", "carro de compras", "canasta", "supermercado", "autoservicio"),
        "medical_beep": ("monitor cardíaco", "monitor cardiaco", "monitor médico", "monitor medico", "electrocardiograma", "signos vitales"),
        "train": ("tren", "metro", "vagón", "vagon", "andén", "anden"),
        "aircraft": ("avión", "avion", "aeronave", "despegue", "aterrizaje", "helicóptero", "helicoptero"),
        "cooking": ("freír", "freir", "sartén", "sarten", "hervir", "cocinar", "cocinando", "fríe", "frie", "chef fríe", "chef frie", "parrilla", "horno"),
        "insects": ("grillos", "cigarras", "chicharras", "insectos"),
        "fire": ("fuego", "fogata", "chimenea", "llamas", "incendio"),
        "pages": ("página", "pagina", "hojas", "libro", "pasar página", "pasar pagina"),
        "school_bell": ("timbre escolar", "campana escolar", "timbre de recreo"),
        "elevator": ("elevador", "ascensor", "puertas del elevador"),
        "bus": ("autobús", "autobus", "camión urbano", "camion urbano", "frenos del autobús", "frenos del autobus"),
        "construction": ("taladro", "excavadora", "martillo neumático", "martillo neumatico", "obra", "demolición", "demolicion"),
        "gym": ("pesas", "mancuernas", "barra de pesas", "máquina de gimnasio", "maquina de gimnasio"),
        "church_bell": ("campanas", "campanadas", "campana de iglesia", "campanario"),
        "elevator": ("elevador", "ascensor", "puertas del elevador"),
    }
    for name, words in rules.items():
        if any(word in t for word in words):
            found.append(name)
    return found

def _voice_key(speaker, speaker_order, voice_choice="auto", preferred_voice=None):
    """Assign a stable voice to any character in any project, not a named cast."""
    name = str(speaker or "narrador").strip().lower()
    index = speaker_order.setdefault(name, len(speaker_order))
    choice = str(voice_choice or "auto").strip().lower()

    # Respect an explicit single-voice preference. In auto mode, alternate
    # the available Latin-American Spanish voices by character, then vary
    # pitch slightly to distinguish additional speakers while keeping each
    # character's assignment stable throughout the story.
    selected = str(preferred_voice or "").strip().lower()
    male_names = {"ald", "alvaro", "sirio", "nestor", "javier"}
    female_names = {"claude", "carina", "celeste", "diana", "aquila", "selena", "estrella"}
    if selected in male_names:
        voice = "ald"
    elif selected in female_names:
        voice = "claude"
    elif choice in ("male", "masculine", "hombre"):
        voice = "ald"
    elif choice in ("female", "feminine", "mujer"):
        voice = "claude"
    else:
        voice = "claude" if index % 2 == 0 else "ald"

    pitch = (0.94, 1.0, 1.06)[index % 3]
    return voice, pitch

def _duration(path):
    result = _run(["ffprobe", "-v", "error", "-show_entries", "format=duration",
                   "-of", "default=noprint_wrappers=1:nokey=1", path])
    return float(result.stdout.strip())

def _write_music(mood, duration, target):
    """Render a soft, changing plucked score instead of a continuous sine-wave drone."""
    scales = {
        "warm": (220, 261.63, 329.63, 392),
        "sad": (220, 261.63, 311.13, 392),
        "suspense": (146.83, 174.61, 220, 293.66),
        "action": (196, 246.94, 293.66, 392),
        "neutral": (164.81, 196, 246.94, 293.66),
        "romantic": (261.63, 329.63, 392, 523.25),
        "comedy": (293.66, 369.99, 440, 587.33),
        "adventure": (146.83, 196.00, 220.00, 293.66),
    }
    notes = scales[mood]
    # Escape commas for FFmpeg's filter-expression parser. Each 1.2-second
    # arpeggio note has a short decay and a quiet octave partial.
    frequency = (
        f"if(eq(mod(floor(t/1.2)\\,4)\\,0)\\,{notes[0]}\\,"
        f"if(eq(mod(floor(t/1.2)\\,4)\\,1)\\,{notes[1]}\\,"
        f"if(eq(mod(floor(t/1.2)\\,4)\\,2)\\,{notes[2]}\\,{notes[3]})))"
    )
    phase = "mod(t\\,1.2)"
    fade = min(0.08, max(0.01, duration / 5))
    fade_out_start = max(0.0, duration - fade)
    source = (
        f"aevalsrc=0.52*exp(-4.2*{phase})*sin(2*PI*({frequency})*t)"
        f"+0.11*exp(-6.5*{phase})*sin(2*PI*({frequency})*2*t):s=48000:d={duration}"
    )
    _run(["ffmpeg", "-y", "-f", "lavfi", "-i", source,
          "-af", f"highpass=f=95,lowpass=f=4200,afade=t=in:d={fade:.3f},"
          f"afade=t=out:st={fade_out_start:.3f}:d={fade:.3f},volume=0.95",
          "-t", duration, "-ar", 48000, "-ac", 2, target])

def _write_ambience(names, duration, target):
    """Mix real field recordings; never fabricate environmental beds from noise."""
    selected = []
    for name in names:
        for asset in AMBIENCE_ASSETS.get(name, ()):
            if asset not in selected:
                selected.append(asset)
    if not selected:
        _run(["ffmpeg", "-y", "-f", "lavfi", "-i",
              f"anullsrc=r=48000:cl=stereo:d={duration}", "-t", duration, target])
        return
    inputs, filters, labels = [], [], []
    fade = min(0.06, max(0.01, duration / 5))
    fade_out_start = max(0.0, duration - fade)
    levels = {
        "rain": (80, 9000, 0.58), "forest": (70, 11000, 0.48),
        "birds": (450, 11000, 0.46), "footsteps": (80, 9000, 0.68), "cafe": (100, 9000, 0.44),
        "city": (55, 11000, 0.48), "engine": (35, 7000, 0.50),
        "workshop": (75, 9000, 0.46), "door": (100, 7500, 0.60),
        "water": (80, 10000, 0.55), "factory": (45, 9000, 0.48),
    }
    for index, name in enumerate(selected):
        path = _natural_audio_file(name)
        inputs += ["-stream_loop", "-1", "-i", str(path)]
        low, high, gain = levels[name]
        filters.append(
            f"[{index}:a]aresample=48000,highpass=f={low},lowpass=f={high},"
            f"volume={gain},atrim=duration={duration}[a{index}]"
        )
        labels.append(f"[a{index}]")
    filters.append(
        "".join(labels) + f"amix=inputs={len(labels)}:duration=longest:normalize=0,"
        f"alimiter=limit=0.92,afade=t=in:d={fade:.3f},"
        f"afade=t=out:st={fade_out_start:.3f}:d={fade:.3f}[out]"
    )
    _run(["ffmpeg", "-y", *inputs, "-filter_complex", ";".join(filters),
          "-map", "[out]", "-t", duration, "-ar", 48000, "-ac", 2, target])


def _write_sfx(names, duration, target):
    inputs, labels = [], []
    recorded_effects = {
        "engine": ("engine", True, 0.58),
        "plant_motor": ("plant_engine", True, 0.52),
        "honk": ("car_horn", False, 0.82),
        "pots": ("pots", False, 0.78),
        "cutlery": ("cutlery", False, 0.78),
        "cooking": ("pots", False, 0.62),
        "coffee": ("coffee", False, 0.78),
        "boiling": ("boiling", False, 0.72),
        "frying": ("frying", False, 0.72),
        "chopping": ("chopping", False, 0.72),
        "siren": ("siren", False, 0.78),
        "alarm": ("alarm", False, 0.68),
        "medical_beep": ("medical", True, 0.62),
        "footsteps": ("footsteps", True, 0.72),
        "door": ("door", False, 0.72),
        "tools": ("workshop", True, 0.48),
        "crowd": ("cafe", True, 0.42),
        "birds": ("birds", True, 0.52),
        "water": ("water", True, 0.52),
        "bus": ("city", True, 0.50),
        "construction": ("workshop", True, 0.48),
    }
    for name in names:
        if name in recorded_effects:
            asset, should_loop, gain = recorded_effects[name]
            path = _natural_audio_file(asset)
            if should_loop:
                inputs += ["-stream_loop", "-1", "-i", str(path)]
            else:
                inputs += ["-i", str(path)]
            index = len(labels)
            labels.append(
                f"[{index}:a]aresample=48000,volume={gain},"
                f"atrim=duration={duration}[s{index}]"
            )
            continue
        if name == "engine":
            src = f"aevalsrc=0.10*sin(2*PI*(58+26*sin(2*PI*0.55*t))*t)*abs(sin(2*PI*0.55*t)):s=48000:d={duration}"
            filt = "lowpass=f=900,afade=t=in:d=0.2,volume=0.65"
        elif name == "footsteps":
            src = f"aevalsrc=0.12*lt(mod(t\\,0.62)\\,0.09)*sin(2*PI*72*t):s=48000:d={duration}"
            filt = "lowpass=f=300,volume=0.8"
        elif name == "door":
            src = f"aevalsrc=0.22*(exp(-35*abs(t-0.35))+0.7*exp(-30*abs(t-0.48)))*sin(2*PI*85*t):s=48000:d={duration}"
            filt = "lowpass=f=800,volume=0.7"
        elif name == "skid":
            src = f"anoisesrc=color=white:amplitude=0.055:sample_rate=48000:duration={duration}"
            filt = "highpass=f=900,lowpass=f=6500,tremolo=f=18:d=0.75,volume=0.38"
        elif name == "impact":
            src = f"anoisesrc=color=brown:amplitude=0.15:sample_rate=48000:duration={duration}"
            filt = "highpass=f=90,lowpass=f=500,agate=threshold=0.04:ratio=8,volume=0.55"
        elif name == "tools":
            src = f"anoisesrc=color=white:amplitude=0.06:sample_rate=48000:duration={duration}"
            filt = "highpass=f=1200,lowpass=f=6500,tremolo=f=7:d=0.6,volume=0.35"
        elif name == "crowd":
            src = f"aevalsrc=0.026*sin(2*PI*(125+6*sin(2*PI*0.27*t))*t)+0.018*sin(2*PI*(590+24*sin(2*PI*0.61*t))*t)+0.012*sin(2*PI*(1280+45*sin(2*PI*0.43*t))*t)+0.007*sin(2*PI*(1900+60*sin(2*PI*0.52*t))*t):s=48000:d={duration}"
            filt = "lowpass=f=3200,highpass=f=100,volume=0.55"
        elif name == "gunshot":
            src = f"anoisesrc=color=white:amplitude=0.18:sample_rate=48000:duration={duration}"
            filt = "highpass=f=900,lowpass=f=7500,agate=threshold=0.025:ratio=12,volume=0.65"
        elif name == "explosion":
            src = f"anoisesrc=color=brown:amplitude=0.18:sample_rate=48000:duration={duration}"
            filt = "lowpass=f=650,agate=threshold=0.035:ratio=8,volume=0.7"
        elif name == "glass":
            src = f"anoisesrc=color=white:amplitude=0.09:sample_rate=48000:duration={duration}"
            filt = "highpass=f=2800,lowpass=f=11000,volume=0.4"
        elif name == "phone":
            src = f"aevalsrc=0.05*sin(2*PI*440*t)+0.05*sin(2*PI*480*t):s=48000:d={duration}"
            filt = "tremolo=f=1.8:d=0.9,volume=0.4"
        elif name == "alarm":
            src = f"aevalsrc=0.08*sin(2*PI*(650+90*sin(2*PI*0.8*t))*t):s=48000:d={duration}"
            filt = "volume=0.45"
        elif name == "water":
            src = f"anoisesrc=color=pink:amplitude=0.09:sample_rate=48000:duration={duration}"
            filt = "highpass=f=180,lowpass=f=3000,tremolo=f=2:d=0.7,volume=0.5"
        elif name == "applause":
            src = f"anoisesrc=color=pink:amplitude=0.07:sample_rate=48000:duration={duration}"
            filt = "highpass=f=700,lowpass=f=6500,tremolo=f=8:d=0.8,volume=0.55"
        elif name == "animal":
            src = f"aevalsrc=0.06*sin(2*PI*(220+55*sin(2*PI*1.2*t))*t):s=48000:d={duration}"
            filt = "lowpass=f=1600,volume=0.4"
        elif name == "cups":
            src = f"aevalsrc=0.12*exp(-18*abs(t-0.08))*sin(2*PI*1800*t)+0.08*exp(-24*abs(t-0.12))*sin(2*PI*2400*t):s=48000:d={duration}"
            filt = "highpass=f=900,lowpass=f=6500,volume=0.55"
        elif name == "laughter":
            src = f"aevalsrc=0.018*sin(2*PI*(520+90*sin(2*PI*3.2*t))*t)*abs(sin(2*PI*2.1*t))+0.010*sin(2*PI*(1050+130*sin(2*PI*2.7*t))*t)*abs(sin(2*PI*1.8*t)):s=48000:d={duration}"
            filt = "bandpass=f=300:w=1800,volume=0.5"
        elif name in ("birds", "animal", "dog", "cat", "horse"):
            base = {"birds": 1900, "animal": 260, "dog": 420, "cat": 720, "horse": 180}[name]
            src = f"aevalsrc=0.07*sin(2*PI*({base}+65*sin(2*PI*1.3*t))*t)*abs(sin(2*PI*2.1*t)):s=48000:d={duration}"
            filt = "lowpass=f=5200,volume=0.38"
        elif name == "cash_register":
            src = f"aevalsrc=0.12*exp(-24*abs(t-0.12))*sin(2*PI*1550*t)+0.08*exp(-28*abs(t-0.2))*sin(2*PI*2100*t):s=48000:d={duration}"
            filt = "highpass=f=700,lowpass=f=6000,volume=0.5"
        elif name == "shopping_cart":
            src = f"aevalsrc=0.018*sin(2*PI*(680+65*sin(2*PI*1.8*t))*t)+0.009*sin(2*PI*(1360+110*sin(2*PI*1.8*t))*t):s=48000:d={duration}"
            filt = "bandpass=f=500:w=2200,tremolo=f=2.4:d=0.55,volume=0.42"
        elif name == "medical_beep":
            src = f"aevalsrc=0.055*sin(2*PI*880*t)*lt(mod(t\\,1.25)\\,0.09):s=48000:d={duration}"
            filt = "volume=0.55"
        elif name == "train":
            src = f"anoisesrc=color=brown:amplitude=0.08:sample_rate=48000:duration={duration}"
            filt = "lowpass=f=950,highpass=f=45,tremolo=f=0.65:d=0.45,volume=0.5"
        elif name == "aircraft":
            src = f"anoisesrc=color=brown:amplitude=0.09:sample_rate=48000:duration={duration}"
            filt = "lowpass=f=600,highpass=f=35,tremolo=f=0.1:d=0.7,volume=0.5"
        elif name == "cooking":
            src = f"anoisesrc=color=pink:amplitude=0.06:sample_rate=48000:duration={duration}"
            filt = "highpass=f=700,lowpass=f=5200,tremolo=f=7:d=0.6,volume=0.45"
        elif name == "insects":
            src = f"aevalsrc=0.025*sin(2*PI*(4300+120*sin(2*PI*5*t))*t):s=48000:d={duration}"
            filt = "highpass=f=2800,lowpass=f=9000,volume=0.35"
        elif name == "fire":
            src = f"anoisesrc=color=brown:amplitude=0.06:sample_rate=48000:duration={duration}"
            filt = "highpass=f=450,lowpass=f=5000,tremolo=f=4:d=0.7,volume=0.4"
        elif name == "pages":
            src = f"anoisesrc=color=white:amplitude=0.035:sample_rate=48000:duration={duration}"
            filt = "highpass=f=900,lowpass=f=7200,tremolo=f=5:d=0.25,volume=0.35"
        elif name == "elevator":
            src = f"aevalsrc=0.06*sin(2*PI*(660+220*t)*t):s=48000:d={duration}"
            filt = "afade=t=in:d=0.03,afade=t=out:st=0.35:d=0.3,volume=0.4"
        elif name == "school_bell" or name == "church_bell":
            base = 1450 if name == "school_bell" else 880
            src = f"aevalsrc=0.08*sin(2*PI*{base}*t)+0.04*sin(2*PI*{base*2}*t):s=48000:d={duration}"
            filt = "afade=t=in:d=0.03,afade=t=out:st=0.8:d=0.7,volume=0.45"
        elif name == "elevator":
            src = f"aevalsrc=0.06*sin(2*PI*(660+220*t)*t):s=48000:d={duration}"
            filt = "afade=t=in:d=0.03,afade=t=out:st=0.35:d=0.3,volume=0.4"
        elif name == "bus":
            src = f"anoisesrc=color=brown:amplitude=0.08:sample_rate=48000:duration={duration}"
            filt = "lowpass=f=950,highpass=f=40,tremolo=f=0.3:d=0.4,volume=0.45"
        elif name == "construction":
            src = f"anoisesrc=color=white:amplitude=0.07:sample_rate=48000:duration={duration}"
            filt = "highpass=f=250,lowpass=f=5000,tremolo=f=6:d=0.6,volume=0.45"
        elif name == "gym":
            src = f"anoisesrc=color=pink:amplitude=0.05:sample_rate=48000:duration={duration}"
            filt = "highpass=f=150,lowpass=f=2600,tremolo=f=1.8:d=0.5,volume=0.35"
        else:
            continue
        inputs += ["-f", "lavfi", "-i", src]
        labels.append(f"[{len(labels)}:a]{filt}[s{len(labels)}]")
    if not inputs:
        _run(["ffmpeg", "-y", "-f", "lavfi", "-i",
              f"anullsrc=r=48000:cl=stereo:d={duration}", "-t", duration, target])
        return
    mix = "".join(f"[s{i}]" for i in range(len(labels)))
    labels.append(f"{mix}amix=inputs={len(labels)}:duration=longest:normalize=0,volume=0.55[out]")
    _run(["ffmpeg", "-y", *inputs, "-filter_complex", ";".join(labels),
          "-map", "[out]", "-t", duration, "-ar", 48000, "-ac", 2, target])

def build_audio_track(prompt, duration, work_dir, audio_script=None, voice_choice="female"):
    """Create one exact-duration stereo WAV and a machine-readable scene manifest."""
    import wave

    duration = float(duration)
    work_dir = pathlib.Path(work_dir)
    work_dir.mkdir(parents=True, exist_ok=True)
    scenes = _split_scenes(prompt, duration)
    # Optional script produced by the Cloudflare Workers AI free-tier binding.
    # Map normalized positions onto the actual scene timeline.
    if isinstance(audio_script, dict):
        script_lines = audio_script.get("dialogues", [])
        script_effects = audio_script.get("effects", [])
        scene_directives = audio_script.get("scene_directives", [])
    elif isinstance(audio_script, list):
        script_lines = audio_script
        script_effects = []
        scene_directives = []
    else:
        script_lines = []
        script_effects = []
        scene_directives = []
    # For production renders, segment boundaries are authoritative. This keeps
    # every sound cue synchronized to its exact 15/30-second visual segment.
    if isinstance(scene_directives, list) and scene_directives:
        timeline = []
        for index, item in enumerate(scene_directives[:160]):
            if not isinstance(item, dict):
                continue
            try:
                start = max(0.0, float(item.get("time_seconds", 0)))
                span = max(0.05, float(item.get("duration_seconds", 15)))
            except (TypeError, ValueError):
                continue
            if start >= duration:
                continue
            span = min(span, duration - start)
            sources = item.get("sources") if isinstance(item.get("sources"), list) else None
            if sources:
                for source in sources:
                    if not isinstance(source, dict):
                        continue
                    try:
                        source_start = start + max(0.0, float(source.get("offset_seconds", 0)))
                        source_span = float(source.get("duration_seconds", 0))
                    except (TypeError, ValueError):
                        continue
                    if source_span <= 0 or source_start >= duration:
                        continue
                    source_span = min(source_span, duration - source_start)
                    timeline.append({
                        "index": len(timeline), "text": str(source.get("text") or ""),
                        "start": source_start, "duration": source_span, "dialogues": [],
                        "mood": "neutral", "ambience": [], "effects": [],
                    })
            else:
                timeline.append({
                    "index": len(timeline), "text": str(item.get("text") or ""),
                    "start": start, "duration": span, "dialogues": [],
                    "mood": "neutral", "ambience": [], "effects": [],
                })
        timeline.sort(key=lambda item: item["start"])
        if timeline:
            cursor = 0.0
            for item in timeline:
                if abs(item["start"] - cursor) > 0.02:
                    raise ValueError("Las indicaciones de audio de los segmentos tienen huecos o solapamientos.")
                cursor += item["duration"]
            if abs(cursor - duration) > 0.10:
                raise ValueError("Las indicaciones de audio no cubren la duración completa de la película.")
            scenes = timeline
    USED_AUDIO_ASSETS.clear()
    for scene in scenes:
        scene["sfx_events"] = []
        music_mood, explicit_ambience, explicit_events = _scene_audio_directives(scene["text"], scene["duration"])
        scene["music_mood"] = music_mood
        scene["explicit_ambience"] = explicit_ambience
        scene["ambience"] = explicit_ambience
        scene["effects"] = []
        # Keep each effect's position derived from the order of its explicit
        # parenthesized cue; only clamp it to the actual shot boundaries.
        for event in explicit_events:
            event["local_position_seconds"] = min(
                max(0.0, float(event.get("local_position_seconds", 0))),
                max(0.0, scene["duration"] - 0.05),
            )
            event["duration_seconds"] = min(
                event["duration_seconds"],
                max(0.05, scene["duration"] - event["local_position_seconds"]),
            )
            scene["sfx_events"].append(event)
    for item in []:  # Sound cues must come from explicit parenthesized scene directions.
        if not isinstance(item, dict):
            continue
        name = str(item.get("name") or "").strip().lower()
        if name not in {"engine", "plant_motor", "honk", "siren", "pots", "cutlery", "coffee", "boiling", "frying", "chopping", "skid", "footsteps", "door", "impact", "tools", "crowd", "gunshot", "explosion", "glass", "phone", "alarm", "water", "applause", "animal", "birds", "dog", "cat", "horse", "cups", "laughter", "cash_register", "shopping_cart", "medical_beep", "train", "aircraft", "cooking", "insects", "fire", "pages", "school_bell", "elevator", "bus", "construction", "gym", "church_bell"}:
            continue
        try:
            absolute_time = max(0.0, min(duration, float(item.get("time_seconds", 0))))
            requested_length = max(0.2, min(4.0, float(item.get("duration_seconds", 1.5))))
        except (TypeError, ValueError):
            continue
        scene_index = next(
            (i for i, scene in enumerate(scenes)
             if scene["start"] <= absolute_time < scene["start"] + scene["duration"]),
            len(scenes) - 1
        )
        local_time = max(0.0, absolute_time - scenes[scene_index]["start"])
        event_length = max(0.2, min(requested_length, scenes[scene_index]["duration"] - local_time))
        scenes[scene_index]["sfx_events"].append({
            "name": name, "local_position_seconds": local_time, "duration_seconds": event_length
        })
    for item in script_lines[:200]:
        if not isinstance(item, dict):
            continue
        speaker = str(item.get("speaker", "")).strip()[:50]
        utterance = re.sub(r"\s+", " ", str(item.get("text", "")).strip())[:20000]
        try:
            position = max(0.0, min(1.0, float(item.get("position", 0.5))))
        except (TypeError, ValueError):
            position = 0.5
        if not speaker or len(utterance) < 2:
            continue
        if item.get("time_seconds") is not None:
            try:
                absolute_time = max(0.0, min(duration, float(item.get("time_seconds"))))
            except (TypeError, ValueError):
                absolute_time = position * duration
            scene_index = next(
                (i for i, scene in enumerate(scenes)
                 if scene["start"] <= absolute_time < scene["start"] + scene["duration"]),
                len(scenes) - 1
            )
            local_seconds = max(0.0, absolute_time - scenes[scene_index]["start"])
            scenes[scene_index]["dialogues"].append({
                "speaker": speaker, "text": utterance, "voice": str(item.get("voice") or ""), "audio_path": item.get("audio_path"), "local_position_seconds": local_seconds
            })
        else:
            scene_index = min(len(scenes) - 1, int(round(position * max(0, len(scenes) - 1))))
            scenes[scene_index]["dialogues"].append({
                "speaker": speaker, "text": utterance, "voice": str(item.get("voice") or ""), "audio_path": item.get("audio_path"), "global_position": position
            })
    speakers = {}
    voice_choice = str(voice_choice or "female").lower()
    if voice_choice not in ("female", "male", "none"):
        voice_choice = "female"
    has_dialogue = any(scene["dialogues"] for scene in scenes)
    needs_local_tts = any(not dialogue.get("audio_path") for scene in scenes for dialogue in scene["dialogues"])
    voices = _ensure_models() if has_dialogue and needs_local_tts and voice_choice != "none" else {}
    if voice_choice == "none":
        for scene in scenes:
            scene["dialogues"] = [dialogue for dialogue in scene["dialogues"] if dialogue.get("audio_path")]
    scene_files, manifest = [], []
    for scene in scenes:
        idx, scene_duration = scene["index"], scene["duration"]
        scene_dir = work_dir / f"audio_scene_{idx:03d}"
        scene_dir.mkdir(parents=True, exist_ok=True)
        music = scene_dir / "music.wav"
        ambience = scene_dir / "ambience.wav"
        sfx = scene_dir / "effects.wav"
        if scene.get("music_mood"):
            _write_music(scene["music_mood"], scene_duration, music)
        else:
            _run(["ffmpeg", "-y", "-f", "lavfi", "-i",
                  f"anullsrc=r=48000:cl=stereo:d={scene_duration}", "-t", scene_duration, music])
        _write_ambience(scene["ambience"], scene_duration, ambience)
        _write_sfx([], scene_duration, sfx)
        inputs = ["-i", str(music), "-i", str(ambience), "-i", str(sfx)]
        has_scene_dialogue = bool(scene["dialogues"])
        music_gain = "0.20" if has_scene_dialogue else "0.30"
        ambience_gain = "0.24" if has_scene_dialogue else "0.34"
        filters = [f"[0:a]volume={music_gain}[music]", f"[1:a]volume={ambience_gain}[amb]", "[2:a]volume=0.48[sfx]"]
        mix_labels = ["[music]", "[amb]", "[sfx]"]
        dialogue_records = []
        dialogue_cursor = 0.35
        for line_index, dialogue in enumerate(scene["dialogues"]):
            if dialogue.get("audio_path"):
                speech_path = pathlib.Path(dialogue["audio_path"])
                if not speech_path.is_file() or speech_path.stat().st_size < 512:
                    raise RuntimeError(f"El audio Speechify de {dialogue['speaker']} no existe o está incompleto.")
                voice_key, pitch = str(dialogue.get("voice") or "speechify"), 1.0
            else:
                voice_key, pitch = _voice_key(dialogue["speaker"], speakers, voice_choice, dialogue.get("voice"))
                speech_path = scene_dir / f"dialogue_{line_index:02d}.wav"
                with wave.open(str(speech_path), "wb") as wav_file:
                    voices[voice_key].synthesize_wav(dialogue["text"], wav_file)
            speech_duration = _duration(str(speech_path))
            # Honor the AI screenplay's normalized position when present; otherwise
            # place explicit dialogue sequentially without cutting speech off.
            if "local_position_seconds" in dialogue:
                desired = max(0.0, min(scene_duration, float(dialogue["local_position_seconds"])))
                start = max(dialogue_cursor, min(desired, max(0.0, scene_duration - min(speech_duration, scene_duration))))
            elif "global_position" in dialogue:
                desired = max(0.0, min(1.0, float(dialogue["global_position"])) * duration - scene["start"])
                start = max(dialogue_cursor, min(desired, max(0.0, scene_duration - min(speech_duration, scene_duration))))
            else:
                start = min(dialogue_cursor, max(0.0, scene_duration - min(speech_duration, scene_duration)))
            dialogue_cursor = start + speech_duration + 0.25
            label = f"voice{line_index}"
            inputs += ["-i", str(speech_path)]
            filters.append(
                f"[{3+line_index}:a]aresample=48000,"
                f"asetrate={int(48000*pitch)},aresample=48000,"
                f"atempo={1.0/pitch:.6f},adelay={int(start*1000)}|{int(start*1000)},"
                f"highpass=f=85,equalizer=f=260:t=q:w=1.0:g=-2,equalizer=f=3200:t=q:w=1.0:g=2.5,lowpass=f=10500,volume=2.0,acompressor=threshold=-22dB:ratio=3.0:attack=4:release=110,alimiter=limit=0.92[{label}]"
            )
            mix_labels.append(f"[{label}]")
            dialogue_records.append({
                "speaker": dialogue["speaker"], "voice": voice_key,
                "provider": "speechify" if dialogue.get("audio_path") else "piper",
                "pitch_variant": pitch, "text": dialogue["text"],
                "scene_offset_seconds": round(start, 3),
            })
        event_records = []
        for event_index, event in enumerate(scene["sfx_events"]):
            event_path = scene_dir / f"effect_event_{event_index:03d}.wav"
            _write_sfx([event["name"]], event["duration_seconds"], str(event_path))
            inputs += ["-i", str(event_path)]
            input_index = 3 + len(dialogue_records) + event_index
            delay_ms = int(round(event["local_position_seconds"] * 1000))
            label = f"event{event_index}"
            filters.append(f"[{input_index}:a]adelay={delay_ms}|{delay_ms},volume=0.82[{label}]")
            mix_labels.append(f"[{label}]")
            event_records.append({
                "name": event["name"],
                "scene_offset_seconds": round(event["local_position_seconds"], 3),
                "duration_seconds": round(event["duration_seconds"], 3)
            })
        scene_fade = min(0.04, max(0.005, scene_duration / 5))
        scene_fade_out = max(0.0, scene_duration - scene_fade)
        filters.append("".join(mix_labels) +
                       f"amix=inputs={len(mix_labels)}:duration=longest:normalize=0,"
                       f"alimiter=limit=0.92,apad,atrim=duration={scene_duration},"
                       f"afade=t=in:d={scene_fade:.3f},"
                       f"afade=t=out:st={scene_fade_out:.3f}:d={scene_fade:.3f}[out]")
        scene_mix = scene_dir / "scene_mix.wav"
        _run(["ffmpeg", "-y", *inputs, "-filter_complex", ";".join(filters),
              "-map", "[out]", "-t", scene_duration, "-ar", 48000, "-ac", 2,
              "-c:a", "pcm_s16le", str(scene_mix)])
        scene_files.append(scene_mix)
        manifest.append({
            "scene": idx + 1, "start_seconds": round(scene["start"], 3),
            "duration_seconds": round(scene_duration, 3), "mood": scene.get("music_mood") or "none",
            "ambience": scene["ambience"], "effects": scene["effects"],
            "dialogues": dialogue_records, "timed_effects": event_records,
        })
    concat = work_dir / "audio_scenes_concat.txt"
    concat.write_text("".join(f"file '{p.as_posix()}'\n" for p in scene_files), encoding="utf-8")
    output = work_dir / "VIDEO_STUDIO_AI_audio.wav"
    _run(["ffmpeg", "-y", "-f", "concat", "-safe", "0", "-i", str(concat),
          "-t", duration, "-af", "loudnorm=I=-14:LRA=9:TP=-1.5",
          "-ar", 48000, "-ac", 2, "-c:a", "pcm_s16le", str(output)])
    actual = _duration(str(output))
    if abs(actual - duration) > 0.10:
        raise RuntimeError(f"Audio duration mismatch: expected {duration:.2f}s, got {actual:.2f}s")
    (work_dir / "audio_scene_manifest.json").write_text(
        json.dumps(manifest, ensure_ascii=False, indent=2), encoding="utf-8"
    )
    credits = [NATURAL_AUDIO_CREDITS[name] for name in sorted(USED_AUDIO_ASSETS) if name in NATURAL_AUDIO_CREDITS]
    (work_dir / "audio_asset_credits.json").write_text(
        json.dumps(credits, ensure_ascii=False, indent=2), encoding="utf-8"
    )
    return output
