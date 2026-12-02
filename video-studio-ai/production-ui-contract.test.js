const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const ui=fs.readFileSync("public/production-ui.js","utf8");
const engine=fs.readFileSync("public/production-engine.js","utf8");
const app=fs.readFileSync("public/app.js","utf8");
test("production workspace requires a destination project and creates segment manifests",()=>{
 assert.match(ui,/generation-project/);
 assert.match(ui,/Selecciona primero el proyecto destino/);
 assert.match(ui,/createManifest/);
 assert.match(ui,/saveManifest/);
});
test("2D segments use only the exact project master images and derived character layers",()=>{
 assert.match(ui,/makeAssetSelect\("Imagen de fondo de esta toma","image"\)/);
 assert.doesNotMatch(ui,/makeAssetSelect\("Clip de video/);
 assert.match(ui,/Capa PNG transparente/);
 assert.match(ui,/VSACpuRenderer\.renderFilm/);
 assert.match(ui,/makeAssetSelect\("Escenario \/ locación","environment"\)/);
 assert.match(engine,/assignAsset/);
 assert.match(engine,/storagePath:asset\.storagePath/);
 assert.match(app,/vsa-assets-loaded/);
});
test("approved dialogue voices are validated before any image generation quota is used",()=>{
 assert.match(ui,/function validateApprovedDialogueAssignments/);
 assert.match(ui,/validateApprovedDialogueAssignments\(manifest\)/);
 assert.match(ui,/Los diálogos no se reescribirán ni sustituirán/);
});

test("all supported durations prepare images and submit to the remote CPU renderer without a GPU queue",()=>{
 assert.match(ui,/window\.VSAProduce2DFilm=async function/);
 assert.match(ui,/await generateSegmentImages\(manifest,generateButton,status\)/);
 assert.match(ui,/stillMissing\.length/);
 assert.match(ui,/VSACpuRenderer\.renderFilm\(manifest,outputStatus\)/);
 assert.doesNotMatch(ui,/wan-queue-submit|Kaggle|Wan 2\.2/);
});
