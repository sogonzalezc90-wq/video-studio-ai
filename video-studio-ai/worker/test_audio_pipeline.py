import sys
import pathlib
import shutil
import tempfile
import unittest
import subprocess
import json
from unittest.mock import patch

sys.path.insert(0, str(pathlib.Path(__file__).parent))
import audio_pipeline as audio


class AudioPipelineTests(unittest.TestCase):
    def test_scene_splitting_preserves_story_and_exact_duration(self):
        prompt = (
            "ESCENA 1: EXT. CARRETERA - TARDE\n"
            "Un auto acelera por la pista mientras comienza la carrera.\n\n"
            "ESCENA 2: INT. TALLER - NOCHE\n"
            "Los hermanos reparan el motor bajo la lluvia."
        )
        scenes = audio._split_scenes(prompt, 60)
        self.assertEqual(len(scenes), 2)
        self.assertAlmostEqual(sum(x["duration"] for x in scenes), 60, places=5)
        self.assertIn("carretera", scenes[0]["text"].lower())
        self.assertIn("taller", scenes[1]["text"].lower())

    def test_character_dialogue_is_assigned_and_biography_is_not_spoken(self):
        text = (
            "Kiyoshima: 24 años de edad, cabello negro y chaqueta de mezclilla.\n"
            "Kiyoshima: 24-year-old tall serious man with short black hair and worn denim jacket.\n"
            "Kiyoshima: «No voy a dejar que se rindan.»\n"
            "Kashymoto: «¡Esta carrera la vamos a ganar!»"
        )
        lines = audio._extract_dialogues(text)
        self.assertEqual([x["speaker"] for x in lines], ["Kiyoshima", "Kashymoto"])
        speaker_order = {}
        self.assertEqual(audio._voice_key("Kiyoshima", speaker_order)[0], "claude")
        self.assertEqual(audio._voice_key("Kashymoto", speaker_order)[0], "ald")
        self.assertNotEqual(audio._voice_key("Kiyoshima", speaker_order)[1], audio._voice_key("Keriko", speaker_order)[1])

    def test_character_casting_uses_available_piper_voice_ids(self):
        self.assertEqual(audio._voice_key("Personaje A", {}, "auto", "claude")[0], "claude")
        self.assertEqual(audio._voice_key("Personaje B", {}, "auto", "ald")[0], "ald")

    def test_scene_sound_design_classifies_events(self):
        text = "El motor acelera, los hermanos corren, la lluvia golpea el taller y se cierra una puerta."
        self.assertIn("race", audio._ambience(text))
        self.assertIn("rain", audio._ambience(text))
        self.assertIn("engine", audio._effects(text))
        self.assertIn("footsteps", audio._effects(text))
        self.assertIn("door", audio._effects(text))
        self.assertIn("gunshot", audio._effects("Se escucha un disparo en el pasillo"))
        self.assertIn("phone", audio._effects("Suena el teléfono celular"))
        self.assertIn("glass", audio._effects("Se rompe el cristal de la ventana"))

    @unittest.skipUnless(shutil.which("ffmpeg") and shutil.which("ffprobe"), "FFmpeg tools unavailable")
    def test_speechify_audio_is_used_without_loading_piper(self):
        with tempfile.TemporaryDirectory() as folder:
            speech = pathlib.Path(folder) / "approved_speechify.mp3"
            subprocess.run([
                "ffmpeg", "-y", "-f", "lavfi", "-i", "sine=frequency=440:duration=0.8",
                "-q:a", "5", str(speech)
            ], check=True, capture_output=True)
            script = {
                "dialogues": [{
                    "speaker": "Personaje A",
                    "text": "Esta es la voz aprobada para ambos motores.",
                    "voice": "geffen_32",
                    "time_seconds": 0.2,
                    "audio_path": str(speech),
                }],
                "effects": [],
            }
            with patch.object(audio, "_ensure_models", side_effect=AssertionError("Piper must not load for Speechify audio")):
                output = audio.build_audio_track(
                    "ESCENA 1: INT. TALLER - DÍA\nDos personajes conversan.",
                    2.0, folder, script, voice_choice="none"
                )
            self.assertTrue(output.is_file())
            manifest = json.loads(
                (pathlib.Path(folder) / "audio_scene_manifest.json").read_text(encoding="utf-8")
            )
            recorded = [line for scene in manifest for line in scene["dialogues"]]
            self.assertEqual(len(recorded), 1)
            self.assertEqual(recorded[0]["voice"], "geffen_32")
            self.assertEqual(recorded[0]["provider"], "speechify")

    def test_dialogue_without_attribution_is_not_invented(self):
        text = "La cámara muestra un automóvil rojo recorriendo una carretera al atardecer."
        self.assertEqual(audio._extract_dialogues(text), [])

    @unittest.skipUnless(shutil.which("ffmpeg") and shutil.which("ffprobe"), "FFmpeg tools unavailable")
    def test_parenthesized_scene_effects_are_scheduled_and_rendered(self):
        with tempfile.TemporaryDirectory() as folder:
            output = audio.build_audio_track(
                "ESCENA 1: INT. CASA - NOCHE\\nUna puerta se cierra. (Efecto de puerta cerrándose).",
                8, folder, {"dialogues": [], "effects": []}, voice_choice="none"
            )
            self.assertTrue(output.exists())
            manifest = json.loads((pathlib.Path(folder) / "audio_scene_manifest.json").read_text(encoding="utf-8"))
            events = manifest[0]["timed_effects"]
            self.assertEqual(events[0]["name"], "door")
            self.assertGreater(events[0]["duration_seconds"], 0)
            self.assertGreater(events[0]["scene_offset_seconds"], 0)

    @unittest.skipUnless(shutil.which("ffmpeg") and shutil.which("ffprobe"), "FFmpeg tools unavailable")
    def test_production_segment_directions_keep_exact_timeline_and_silence(self):
        with tempfile.TemporaryDirectory() as folder:
            output = audio.build_audio_track(
                "Historia con diálogos aprobados que deben conservarse.",
                4, folder,
                {
                    "dialogues": [], "effects": [],
                    "scene_directives": [
                        {"text": "(Música instrumental original de acción). (Puerta cerrándose).",
                         "time_seconds": 0, "duration_seconds": 2},
                        {"text": "(Sin música de fondo).",
                         "time_seconds": 2, "duration_seconds": 2},
                    ],
                },
                voice_choice="none",
            )
            self.assertTrue(output.exists())
            manifest = json.loads((pathlib.Path(folder) / "audio_scene_manifest.json").read_text(encoding="utf-8"))
            self.assertEqual(len(manifest), 2)
            self.assertEqual(manifest[0]["mood"], "action")
            self.assertEqual(manifest[1]["mood"], "none")
            self.assertEqual(manifest[0]["timed_effects"][0]["name"], "door")
            self.assertAlmostEqual(manifest[1]["start_seconds"], 2.0, delta=0.01)
            self.assertAlmostEqual(sum(row["duration_seconds"] for row in manifest), 4.0, delta=0.01)

    def test_negative_sound_direction_suppresses_the_named_effect(self):
        _, ambience, events = audio._scene_audio_directives("(Sin sonido de motor ni efectos adicionales).", 8)
        self.assertEqual(ambience, [])
        self.assertEqual(events, [])

    def test_location_mention_does_not_add_ambient_bed_without_an_ambience_direction(self):
        _, ambience, events = audio._scene_audio_directives(
            "(Sirenas de patrulla circulando por la calle).", 10
        )
        self.assertNotIn("city", ambience)
        self.assertIn("siren", [event["name"] for event in events])
        _, directed_ambience, _ = audio._scene_audio_directives(
            "(Ambiente urbano de calle con tráfico distante).", 10
        )
        self.assertIn("city", directed_ambience)

    def test_multiple_effects_keep_their_written_order_inside_one_shot(self):
        _, _, events = audio._scene_audio_directives(
            "(Sirenas de patrulla. Motores acelerando. Neumáticos derrapando en curvas).", 12
        )
        self.assertEqual([event["name"] for event in events], ["siren", "engine", "skid"])
        positions = [event["local_position_seconds"] for event in events]
        self.assertEqual(positions, sorted(positions))
        self.assertEqual(len(set(positions)), len(positions))

    def test_environment_beds_are_loaded_only_from_parenthesized_directions(self):
        quiet = audio._scene_audio_directives("Un zoológico con leones y aves.", 8)
        self.assertEqual(quiet[1], [])
        directed = audio._scene_audio_directives(
            "Un zoológico con leones y aves. (Ambiente natural de zoológico con aves y animales a distancia).", 8
        )
        self.assertIn("zoo", directed[1])

    def test_parenthesized_audio_directions_are_scene_specific(self):
        action = audio._scene_audio_directives(
            "Persecución de autos. (Música instrumental original de suspenso y acción). "
            "(Sirenas de patrulla). (Motores acelerando y cambios de velocidad). "
            "(Neumáticos derrapando en curvas).", 15
        )
        self.assertEqual(action[0], "suspense")
        self.assertEqual({event["name"] for event in action[2]}, {"siren", "engine", "skid"})
        quiet = audio._scene_audio_directives("Un bosque tranquilo. (Sin música de fondo). (Pájaros cantando, viento suave).", 15)
        self.assertIsNone(quiet[0])
        self.assertEqual(set(quiet[1]), {"birds", "wind"})
        self.assertEqual(quiet[2], [])
        silent = audio._scene_audio_directives("Un diálogo en una habitación.", 15)
        self.assertIsNone(silent[0])
        self.assertEqual(silent[1], [])
        self.assertEqual(silent[2], [])

    @unittest.skipUnless(shutil.which("ffmpeg") and shutil.which("ffprobe"), "FFmpeg tools unavailable")
    def test_procedural_music_ambience_and_sfx_render(self):
        with tempfile.TemporaryDirectory() as folder:
            root = pathlib.Path(folder)
            music = root / "music.wav"
            ambience = root / "ambience.wav"
            effects = root / "effects.wav"
            fixture = root / "recorded_fixture.ogg"
            subprocess.run([
                "ffmpeg", "-y", "-f", "lavfi", "-i", "sine=frequency=420:duration=3",
                "-c:a", "libvorbis", str(fixture)
            ], check=True, capture_output=True)
            audio._write_music("action", 1.5, str(music))
            # Keep the render test deterministic and independent of Wikimedia rate limits.
            with patch.object(audio, "_natural_audio_file", return_value=fixture):
                audio._write_ambience(
                    ["rain", "race", "night", "zoo", "clinic", "market", "mall",
                     "restaurant", "cafe", "city", "airport", "factory"], 1.5, str(ambience)
                )
                audio._write_sfx(
                    ["engine", "plant_motor", "honk", "siren", "pots", "cutlery", "coffee", "boiling", "frying", "chopping",
                     "footsteps", "door", "impact", "tools", "crowd", "birds", "animal",
                     "dog", "cat", "horse", "cash_register", "shopping_cart", "medical_beep",
                     "train", "aircraft", "cooking", "insects", "fire", "pages", "school_bell",
                     "elevator", "bus", "construction", "gym", "church_bell"], 1.5, str(effects)
                )
            for path in (music, ambience, effects):
                self.assertTrue(path.exists())
                self.assertGreater(path.stat().st_size, 1000)
                self.assertAlmostEqual(audio._duration(str(path)), 1.5, delta=0.1)


    def test_ambience_uses_real_field_recordings_not_tone_or_noise_synthesis(self):
        import inspect
        source = inspect.getsource(audio._write_ambience)
        module = pathlib.Path(audio.__file__).read_text(encoding="utf-8")
        self.assertNotIn("anoisesrc", source)
        self.assertNotIn("aevalsrc", source)
        self.assertIn("_natural_audio_file(name)", source)
        self.assertIn("Cafe_ambiance.ogg", module)
        self.assertIn("Rain.ogg", module)
        self.assertIn("Maserati_GranTurismo_S_Exhaust.ogg", module)
        self.assertIn("Forest_track.ogg", module)
        self.assertIn("Birdsong_mild_sunny_day.ogg", module)
        self.assertNotIn("20090610_0_ambience.ogg", module)

    @unittest.skipUnless(shutil.which("ffmpeg") and shutil.which("ffprobe"), "FFmpeg tools unavailable")
    def test_music_is_audible_and_changes_over_time_without_a_steady_hum(self):
        import array
        import wave
        with tempfile.TemporaryDirectory() as folder:
            output = pathlib.Path(folder) / "score.wav"
            audio._write_music("action", 4.8, str(output))
            with wave.open(str(output), "rb") as wav:
                samples = array.array("h", wav.readframes(wav.getnframes()))
                rate = wav.getframerate()
            if sys.byteorder != "little":
                samples.byteswap()
            mono = samples[::2]
            frame = int(rate * 0.24)
            levels = []
            for offset in range(0, len(mono) - frame, frame):
                chunk = mono[offset:offset + frame]
                levels.append((sum(x * x for x in chunk) / len(chunk)) ** 0.5)
            self.assertGreater(max(levels), 120, "Music must be clearly audible")
            self.assertGreater(max(levels) - min(levels), 35, "Plucked score must vary rather than remain a constant drone")
            self.assertGreater(sum(1 for x in levels if x > 60), len(levels) // 2)

    @unittest.skipUnless(shutil.which("ffmpeg") and shutil.which("ffprobe"), "FFmpeg tools unavailable")
    def test_speech_music_and_ambience_mix_is_loud_without_clipping(self):
        import json
        with tempfile.TemporaryDirectory() as folder:
            root = pathlib.Path(folder)
            music = root / "music.wav"
            ambience = root / "ambience.wav"
            voice = root / "speech_reference.wav"
            output = root / "mastered_mix.wav"
            audio._write_music("warm", 6.0, str(music))
            audio._write_ambience(["cafe"], 6.0, str(ambience))
            speech_source = (
                "aevalsrc=0.11*sin(2*PI*(170+12*sin(2*PI*5*t))*t)*abs(sin(2*PI*4.8*t))"
                "+0.055*sin(2*PI*(720+70*sin(2*PI*4.2*t))*t)*abs(sin(2*PI*4.8*t))"
                "+0.025*sin(2*PI*(1800+150*sin(2*PI*3.5*t))*t)*abs(sin(2*PI*4.8*t)):s=48000:d=6"
            )
            audio._run(["ffmpeg", "-y", "-f", "lavfi", "-i", speech_source,
                        "-t", "6", "-ar", "48000", "-ac", "2", str(voice)])
            graph = (
                "[0:a]volume=0.38[music];"
                "[1:a]volume=0.48[ambience];"
                "[2:a]aresample=48000,volume=2.0,"
                "acompressor=threshold=-22dB:ratio=3.0:attack=4:release=110,"
                "alimiter=limit=0.92[voice];"
                "[music][ambience][voice]amix=inputs=3:duration=longest:normalize=0,"
                "alimiter=limit=0.92,apad,atrim=duration=6,"
                "loudnorm=I=-14:LRA=9:TP=-1.5[out]"
            )
            audio._run(["ffmpeg", "-y", "-i", str(music), "-i", str(ambience),
                        "-i", str(voice), "-filter_complex", graph,
                        "-map", "[out]", "-ar", "48000", "-ac", "2", str(output)])
            measured = audio._run([
                "ffmpeg", "-hide_banner", "-i", str(output),
                "-af", "loudnorm=I=-14:LRA=9:TP=-1.5:print_format=json",
                "-f", "null", "-"
            ])
            report = measured.stderr
            start, end = report.rfind("{"), report.rfind("}")
            self.assertGreater(end, start, "FFmpeg must return integrated loudness measurements")
            metrics = json.loads(report[start:end + 1])
            self.assertGreaterEqual(float(metrics["input_i"]), -16.0)
            self.assertLessEqual(float(metrics["input_i"]), -12.0)
            self.assertLessEqual(float(metrics["input_tp"]), -1.5)

    def test_voice_mastering_and_final_loudness_contract(self):
        source = pathlib.Path(audio.__file__).read_text(encoding="utf-8")
        self.assertIn('equalizer=f=3200:t=q:w=1.0:g=2.5', source)
        self.assertIn('volume=2.0,acompressor=threshold=-22dB:ratio=3.0', source)
        self.assertIn('loudnorm=I=-14:LRA=9:TP=-1.5', source)
        self.assertIn('music_gain = "0.20" if has_scene_dialogue else "0.30"', source)
        self.assertIn('ambience_gain = "0.24" if has_scene_dialogue else "0.34"', source)
        self.assertIn("_scene_audio_directives(scene[\"text\"]", source)
        self.assertIn("0.52*exp(-4.2", source)
        self.assertIn("fade = min(0.08", source)
        self.assertIn("scene_fade = min(0.04", source)
        self.assertNotIn("afade=t=in:d=1.2", source)

    @unittest.skipUnless(shutil.which("ffmpeg") and shutil.which("ffprobe"), "FFmpeg tools unavailable")
    def test_final_audio_is_rendered_with_audible_normalized_level(self):
        with tempfile.TemporaryDirectory() as folder:
            output = audio.build_audio_track(
                "ESCENA 1: INT. CAFETERÍA - TARDE. Dos amigos conversan y chocan sus tazas. "
                "(Música instrumental original ligera).",
                3.0,
                folder,
            )
            self.assertTrue(output.exists())
            probe = audio._run([
                "ffmpeg", "-hide_banner", "-i", str(output),
                "-af", "volumedetect", "-f", "null", "-"
            ])
            self.assertIn("max_volume:", probe.stderr)
            self.assertNotIn("max_volume: -inf dB", probe.stderr)
    def test_requested_public_and_service_locations_are_detected(self):
        cases = {
            "Un día en el zoológico con leones y aves": "zoo",
            "Un consultorio médico con sala de espera": "clinic",
            "Un mercado con vendedores y puestos": "market",
            "Una plaza comercial con tiendas": "mall",
            "Una cafetería llena de clientes": "cafe",
            "Un restaurante con comensales": "restaurant",
            "Un autódromo con pista de carreras y boxes": "race",
            "Una avenida con tráfico y semáforos": "city",
            "Una biblioteca silenciosa": "library",
            "Una escuela durante el recreo": "school",
            "Un museo con una exposición": "museum",
            "El lobby de un hotel": "hotel",
            "Una iglesia con campanario": "church",
            "Un parque público": "park",
            "Una piscina techada": "pool",
            "Una terminal de autobuses": "bus",
            "Una obra con maquinaria pesada": "construction",
            "Un teatro con butacas": "theater",
            "Un gimnasio con pesas": "gym",
            "Una casa familiar con sala y cocina": "home",
            "Una planta de producción con maquinaria": "factory",
        }
        for prompt, expected in cases.items():
            with self.subTest(prompt=prompt):
                self.assertIn(expected, audio._ambience(prompt))

    def test_multiple_ambiences_can_coexist_in_one_scene(self):
        found = audio._ambience(
            "Un zoológico al aire libre junto a una avenida, con aves y lluvia."
        )
        for expected in ("zoo", "city", "rain"):
            self.assertIn(expected, found)

    def test_contextual_actions_cover_animals_health_retail_food_and_transport(self):
        prompt = (
            "Los leones rugen y los pájaros cantan. El monitor cardíaco emite pitidos. "
            "La caja registradora suena, el carrito rueda, el chef fríe, el avión despega "
            "y el tren llega. Alguien pasa páginas, suena el timbre escolar y las campanas, "
            "se abre el elevador, pasa un autobús, trabajan con un taladro y levantan pesas."
        )
        effects = audio._effects(prompt)
        for name in (
            "animal", "birds", "medical_beep", "cash_register",
            "shopping_cart", "cooking", "aircraft", "train", "pages",
            "school_bell", "church_bell", "elevator", "bus", "construction", "gym"
        ):
            with self.subTest(effect=name):
                self.assertIn(name, effects)


    def test_expanded_factory_kitchen_traffic_and_hospital_sound_cues(self):
        mood, ambience, events = audio._scene_audio_directives(
            "La escena muestra una planta industrial y luego una cafetería. "
            "(Ambiente de planta industrial con banda transportadora y motores de plantas de producción). "
            "(Claxon de coche y sirenas de patrulla). "
            "(Ollas y cucharas golpeando, cubiertos sobre la mesa). "
            "(Cafetera, ollas y cucharas, cubiertos, agua hirviendo, "
            "friendo alimentos en una sartén y picar verduras). "
            "(Monitor cardíaco emitiendo pitidos y alarma médica).",
            18,
        )
        names = [event["name"] for event in events]
        self.assertIn("factory", ambience)
        for expected in ("plant_motor", "honk", "siren", "pots", "cutlery", "coffee", "boiling", "frying", "chopping", "medical_beep", "alarm"):
            self.assertIn(expected, names)
        self.assertNotIn("engine", names, "Industrial motors must not be misclassified as car engines")
        self.assertEqual(names.count("alarm"), 1, "Patrol sirens must not duplicate the separately requested medical alarm")
        self.assertEqual(mood, None)

    def test_final_mp4_embeds_the_audio_asset_credits(self):
        worker_source = pathlib.Path(__file__).with_name("kaggle_supabase_worker.py").read_text(encoding="utf-8")
        self.assertIn("audio_asset_credits.json", worker_source)
        self.assertIn('mux_command.extend(["-metadata", "comment=" + credit_comment])', worker_source)
        self.assertIn("Audio was trimmed/looped and mixed for scene timing.", worker_source)

    def test_new_real_audio_assets_have_explicit_reuse_credits(self):
        self.assertEqual(audio.AMBIENCE_ASSETS["factory"], ("factory",))
        for name in ("city", "engine", "factory", "plant_engine", "pots", "cutlery", "car_horn", "coffee", "boiling", "frying", "chopping", "siren", "alarm", "medical"):
            self.assertIn(name, audio.NATURAL_AUDIO_SOURCES)
            self.assertIn(name, audio.NATURAL_AUDIO_CREDITS)
            self.assertTrue(audio.NATURAL_AUDIO_CREDITS[name]["source"].startswith("https://commons.wikimedia.org/"))
            self.assertTrue(audio.NATURAL_AUDIO_CREDITS[name]["license"])
            self.assertNotEqual(audio.NATURAL_AUDIO_CREDITS[name]["license"], "CC BY-SA 4.0")

    def test_production_audio_ignores_unparenthesized_story_actions(self):
        music, ambience, events = audio._scene_audio_directives(
            "El automóvil acelera, derrapa y la patrulla se aproxima con sirenas.", 5
        )
        self.assertIsNone(music)
        self.assertEqual(ambience, [])
        self.assertEqual(events, [])

    @unittest.skipUnless(shutil.which("ffmpeg") and shutil.which("ffprobe"), "FFmpeg tools unavailable")
    def test_per_shot_audio_sources_keep_effects_inside_the_requested_shot(self):
        with tempfile.TemporaryDirectory() as folder:
            output = audio.build_audio_track(
                "Diálogo aprobado de prueba.", 4, folder,
                {
                    "dialogues": [], "effects": [],
                    "scene_directives": [{
                        "text": "(Sin música ni efectos añadidos).",
                        "time_seconds": 0, "duration_seconds": 4,
                        "sources": [
                            {"text": "Toma 1 (Puerta cerrándose).", "offset_seconds": 0, "duration_seconds": 2},
                            {"text": "Toma 2: un personaje mira por la ventana.", "offset_seconds": 2, "duration_seconds": 2},
                        ],
                    }],
                },
                voice_choice="none",
            )
            self.assertTrue(output.is_file())
            manifest = json.loads((pathlib.Path(folder) / "audio_scene_manifest.json").read_text(encoding="utf-8"))
            self.assertEqual(len(manifest), 2)
            self.assertEqual([row["start_seconds"] for row in manifest], [0.0, 2.0])
            self.assertEqual([event["name"] for event in manifest[0]["timed_effects"]], ["door"])
            self.assertEqual(manifest[1]["timed_effects"], [])
            self.assertEqual(manifest[1]["mood"], "none")


if __name__ == "__main__":
    unittest.main()
