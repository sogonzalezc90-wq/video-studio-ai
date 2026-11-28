const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");

const jobs = fs.readFileSync("functions/api/jobs.js", "utf8");

test("Spanish speech generation uses the approved Speechify Mexican Spanish model", () => {
  assert.match(jobs, /SPEECH_PROVIDER="Speechify AI Build/);
  assert.match(jobs, /SPEECHIFY_MODEL="simba-3\.0"/);
  assert.match(jobs, /SPEECHIFY_LANGUAGE="es-MX"/);
  assert.match(jobs, /https:\/\/api\.speechify\.ai\/v1\/audio\/stream/);
  assert.match(jobs, /action==="generate_speech"/);
  assert.match(jobs, /"content-type":"audio\/mpeg"/);
  assert.doesNotMatch(jobs, /@cf\/deepgram\/aura-2-es/);
});

test("Speechify requests enforce the current text and voice identifier limits", () => {
  assert.match(jobs, /MAX_SPEECH_TEXT=20000/);
  assert.match(jobs, /MAX_SPEECH_BATCH_CHARS=21000/);
  assert.match(jobs, /Array\.from\(text\)\.length/);
  assert.match(jobs, /invalid_speech_text/);
  assert.match(jobs, /invalid_speaker/);
  assert.match(jobs, /Selecciona una voz del catálogo mexicano de Speechify/);
});

test("speech and image generation explicitly prohibit paid-provider fallback", () => {
  assert.match(jobs, /paidFallback:false/);
  assert.match(jobs, /speechify-free-only-no-paid-fallback/);
  assert.match(jobs, /No se recurrió a servicios de pago/);
  assert.match(jobs, /No se activará ningún proveedor de pago/);
});

test("FLUX 2 Klein image requests use multipart input rather than JSON", () => {
  assert.match(jobs, /FLUX\.2 Klein 4B accepts multipart input only/);
  assert.match(jobs, /form\.set\("prompt",strengthenPrompt\(prompt\)\)/);
  assert.match(jobs, /multipart:\s*\{\s*body:multipartRequest\.body/);
  assert.doesNotMatch(jobs, /env\.AI\.run\(IMAGE_MODEL,\{prompt:strengthenPrompt\(prompt\),width:1024,height:576\}\)/);
});

test("Speechify batches enforce per-request and total character limits without a paid fallback", () => {
  assert.match(jobs, /action==="generate_speech_batch"/);
  assert.match(jobs, /rows\.length>15/);
  assert.match(jobs, /MAX_SPEECH_BATCH_CHARS=21000/);
  assert.match(jobs, /reserveSpeechifyCharacters\(speechAuth,totalCharacters\)/);
  assert.match(jobs, /speechify_monthly_free_quota_exhausted/);
  assert.match(jobs, /billing:"speechify-free-only"/);
});

test("Wan 2.2 reuses saved approved Speechify MP3 paths and does not synthesize dialogue again", () => {
  assert.match(jobs, /speechify_audio_not_prepared/);
  assert.ok(jobs.includes('auth.user.id+"/"+projectId+"/speechify/"+speechifyBatchId+"/'));
  assert.ok(jobs.includes("speechAudioPaths.some(path=>typeof path!==\\"string\\"||!path.startsWith(expectedPrefix)||!/^.+\\\\.mp3$/i.test(path))"));
  assert.ok(jobs.includes("line.audio_storage_path=speechAudioPaths[index]"));
  assert.match(jobs, /effects:\[\]/);
  assert.doesNotMatch(jobs, /synthesizeSpeechify\(line\.text/);
});
