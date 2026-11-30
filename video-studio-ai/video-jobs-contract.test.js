const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const api=fs.readFileSync("functions/api/jobs.js","utf8");
const app=fs.readFileSync("public/app.js","utf8");
const maker=fs.readFileSync("public/video-maker.js","utf8");

test("legacy neural and GPU video queue routes are removed from the Pages API",()=>{
 assert.doesNotMatch(api,/createVideoJob|listVideoJobs|onRequestDelete|video_jobs|queueAuth|Kaggle|Wan 2\\.2/);
 assert.match(api,/neural_video_disabled/);
 assert.match(api,/},410\\)/);
});
test("the application no longer exposes or invokes Wan/Kaggle job controls",()=>{
 assert.doesNotMatch(app,/Wan 2\\.2|Kaggle|wan-queue|submitWanJob|loadWanJobs|cancelWanJob/);
 assert.match(maker,/VSAProduce2DFilm/);
});
test("legacy database objects are only referenced by project cleanup, not by a production queue",()=>{
 assert.match(app,/from\\("video_jobs"\\)\\.delete/);
 assert.doesNotMatch(api,/video_jobs|claim_next_video_job|cancel_video_job/);
});
