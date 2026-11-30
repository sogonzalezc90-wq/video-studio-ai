const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const api=fs.readFileSync("functions/api/jobs.js","utf8");
const app=fs.readFileSync("public/app.js","utf8");
const maker=fs.readFileSync("public/video-maker.js","utf8");
const production=fs.readFileSync("public/production-ui.js","utf8");

test("the former GPU queue is absent from active production entry points",()=>{
 for(const source of [api,app,maker,production]){
  assert.doesNotMatch(source,/createVideoJob|listVideoJobs|submitWanJob|cancelWanJob|loadWanJobs|Kaggle|Wan 2\.2/i);
 }
 assert.match(api,/neural_video_disabled/);
 assert.match(api,/videoMode:"2d-local-only"/);
});

test("active API has no legacy job listing, cancellation or delete route",()=>{
 assert.doesNotMatch(api,/rpc\/cancel_video_job/i);
 assert.doesNotMatch(api,/action==="cancel"/i);
 assert.doesNotMatch(api,/export async function onRequestDelete/);
 assert.doesNotMatch(api,/from\("video_jobs"\)/);
});

test("the production UI only starts the unified local 2D production engine",()=>{
 assert.match(maker,/VSAProduce2DFilm/);
 assert.match(production,/VSASemanticInterpreter\.analyze/);
 assert.doesNotMatch(app,/cancelWanJob|action:"cancel"/);
});

// The historical Supabase migration is retained only for existing installations
// and cleanup of old project records; no active API or UI path invokes its worker RPCs.
