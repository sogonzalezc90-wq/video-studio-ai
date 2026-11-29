import sys
import pathlib
import shutil
import tempfile
import unittest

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
        self.assertEqual(audio._voice_key("Kiyoshima", {})[0], "claude")
        self.assertEqual(audio._voice_key("Kashymoto", {})[0], "ald")
        self.assertNotEqual(audio._voice_key("Kiyoshima", {})[1], audio._voice_key("Keriko", {})[1])

    def test_character_casting_uses_available_piper_voice_ids(self):
        self.assertEqual(audio._voice_key("Personaje A", {}, "auto", "claude")[0], "claude")
        self.assertEqual(audio._voice_key("Personaje B", {}, "auto", "ald")[0], "ald")

    def test_scene_sound_design_classifies_events(self):
        text = "(ambiente de carrera y lluvia en el taller; motor de coche, pasos y puerta)"
        self.assertIn("race", audio._ambience(text))
        self.assertIn("rain", audio._ambience(text))
        self.assertIn("workshop", audio._ambience(text))
        self.assertIn("engine", audio._effects(text))
        self.assertIn("footsteps", audio._effects(text))
        self.assertIn("door", audio._effects(text))
        self.assertIn("gunshot", audio._effects("(disparo en el pasillo)"))
        self.assertIn("phone", audio._effects("(suena el teléfono celular)"))
        self.assertIn("glass", audio._effects("(se rompe el cristal de la ventana)"))


    def test_audio_is_silent_unless_cues_are_explicitly_parenthesized(self):
        narrative = "Un coche entra al taller mientras llueve y el mecánico trabaja."
        self.assertEqual(audio._ambience(narrative), [])
        self.assertEqual(audio._effects(narrative), [])
        self.assertEqual(audio._audio_cue_text(narrative), "")
        cue = "(ambiente de taller y lluvia; motores de coche, herramientas y sirenas)"
        self.assertIn("workshop", audio._ambience(cue))
        self.assertIn("rain", audio._ambience(cue))
        self.assertIn("engine", audio._effects(cue))
        self.assertIn("tools", audio._effects(cue))
        self.assertIn("siren", audio._effects(cue))

    def test_expanded_locations_and_everyday_sound_catalog(self):
        self.assertIn("hospital", audio._ambience("(ambiente de hospital)"))
        self.assertIn("cafe", audio._ambience("(ambiente de cafetería)"))
        self.assertIn("factory", audio._ambience("(ambiente de planta industrial)"))
        self.assertIn("home", audio._ambience("(ambiente de casa)"))
        for cue, expected in (
            ("(claxon de coche)", "honk"),
            ("(motores de plantas de producción)", "plant_motor"),
            ("(sirenas de patrulla)", "siren"),
            ("(sonido de ollas y cucharas)", "pots"),
            ("(cubiertos y platos)", "cutlery"),
            ("(cafetera espresso)", "coffee"),
            ("(monitor cardíaco)", "medical"),
        ):
            self.assertIn(expected, audio._effects(cue), cue)

    def test_music_is_only_enabled_by_an_explicit_music_direction(self):
        silent_scene = audio._split_scenes("ESCENA 1: INT. CASA - DÍA\\nDos personas conversan.", 10)[0]
        music_scene = audio._split_scenes("ESCENA 1: INT. CASA - DÍA\\nDos personas conversan.\\n(música instrumental cálida)", 10)[0]
        self.assertFalse(silent_scene["music_enabled"])
        self.assertTrue(music_scene["music_enabled"])

    def test_dialogue_without_attribution_is_not_invented(self):
        text = "La cámara muestra un automóvil rojo recorriendo una carretera al atardecer."
        self.assertEqual(audio._extract_dialogues(text), [])

    @unittest.skipUnless(shutil.which("ffmpeg") and shutil.which("ffprobe"), "FFmpeg tools unavailable")
    def test_screenplay_effects_are_scheduled_at_their_segment_time(self):
        with tempfile.TemporaryDirectory() as folder:
            output = audio.build_audio_track(
                "ESCENA 1: INT. CASA - NOCHE\\nUna puerta se cierra.",
                8,
                folder,
                {"dialogues": [], "effects": [{"name": "door", "time_seconds": 3.0, "duration_seconds": 1.2}]},
            )
            self.assertTrue(output.exists())
            import json
            manifest = json.loads((pathlib.Path(folder) / "audio_scene_manifest.json").read_text(encoding="utf-8"))
            events = manifest[0]["timed_effects"]
            self.assertEqual(events[0]["name"], "door")
            self.assertAlmostEqual(events[0]["scene_offset_seconds"], 3.0, delta=0.1)

    @unittest.skipUnless(shutil.which("ffmpeg") and shutil.which("ffprobe"), "FFmpeg tools unavailable")
    def test_procedural_music_ambience_and_sfx_render(self):
        with tempfile.TemporaryDirectory() as folder:
            root = pathlib.Path(folder)
            music = root / "music.wav"
            ambience = root / "ambience.wav"
            effects = root / "effects.wav"
            audio._write_music("action", 1.5, str(music))
            audio._write_ambience(["rain", "race", "night"], 1.5, str(ambience))
            audio._write_sfx(["engine", "plant_motor", "honk", "siren", "footsteps", "door", "impact", "tools", "crowd", "pots", "cutlery", "coffee", "medical"], 1.5, str(effects))
            for path in (music, ambience, effects):
                self.assertTrue(path.exists())
                self.assertGreater(path.stat().st_size, 1000)
                self.assertAlmostEqual(audio._duration(str(path)), 1.5, delta=0.1)


if __name__ == "__main__":
    unittest.main()
