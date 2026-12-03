# VIDEO STUDIO AI — 9apes on-demand CPU renderer

The production export path is a **one-shot GitHub Actions job** on the configured 9apes self-hosted CPU runner. It renders the existing programmed 2D film in headless Chromium and stores the MP4 in the user's private Supabase project.

This production path is CPU-only. It does not use Wan, Kaggle, neural video generation, CUDA, NVIDIA, GPU rendering, a persistent HTTP worker, a local-render fallback, or a paid provider.

## Production architecture

1. The authenticated Cloudflare Pages Function validates the user, project, master-image manifest and Supabase session.
2. It creates a durable `video_jobs` row, reserves the approved monthly runner-minute budget, and stores the short-lived user session in the private Supabase schema.
3. Cloudflare dispatches `.github/workflows/9apes-on-demand-cpu-render.yml` with the Supabase job UUID.
4. GitHub Actions assigns the job only when a matching 9apes runner is online and idle.
5. The one-shot `cpu-render-worker/run-job.mjs` loads the job, marks it as processing, and calls `renderOnCpu` from `server.mjs`. The `VSA_ON_DEMAND_JOB=1` flag prevents the legacy HTTP listener from starting.
6. Chromium renders the 2D manifest with GPU disabled. The worker uploads the MP4 to the user's `video-renders` bucket and registers it in `project_assets`.
7. The workflow removes the temporary Supabase session and the runner workspace after the job.

**A successful GitHub dispatch is not proof that a runner was assigned.** The workflow run name includes the Supabase job UUID. The Cloudflare status endpoint looks up that exact run and its `render` job. The UI reports runner assignment only after GitHub returns a non-empty `runner_name`. A queued job with an empty runner name means no CPU has started the work.

## Required configuration

### Cloudflare Pages secrets

- `GITHUB_ACTIONS_DISPATCH_TOKEN`: fine-grained GitHub token with Actions read/write permission for this repository.
- Existing Supabase URL and public/anon key used by the authenticated Pages Function.

Optional Pages variable:

- `GITHUB_ACTIONS_REF`: workflow branch, default `main`.

### GitHub Actions secrets and variables

Secrets:

- `SUPABASE_URL`
- `SUPABASE_ANON_KEY`
- `SUPABASE_SERVICE_ROLE_KEY`

Repository variable:

- `APP_ORIGIN`: exact HTTPS origin of the deployed VIDEO STUDIO AI Pages app.

### 9apes runner requirements

The workflow requests the single provider label `9apes-2vcpu-ubuntu-2404`. Do not combine it with `self-hosted`, `linux`, or `x64`: the configured 9apes runner is registered against the provider label, and GitHub requires every label in `runs-on` to match. The runner must be online, idle, authorized for this repository, and able to reach GitHub, Cloudflare Pages and Supabase over HTTPS. If GitHub shows the workflow job as `queued` and `runner_name` is empty, the runner has not accepted the job; no Chromium render has started.

Do not configure `CPU_RENDER_URL`, `CPU_RENDER_TOKEN`, or a permanent HTTP endpoint. They are not part of this architecture.

## One-shot runner execution

The workflow uses Node.js 22 and executes:

```sh
cd video-studio-ai/cpu-render-worker
node run-job.mjs
```

Required process environment:

- `VSA_ON_DEMAND_JOB=1`
- `VSA_VIDEO_JOB_ID`
- `SUPABASE_URL`
- `SUPABASE_ANON_KEY`
- `SUPABASE_SERVICE_ROLE_KEY`
- `APP_ORIGIN`

The service-role key is restricted to the GitHub Actions process and is never sent to browser code. The user's short-lived session is used for owner-scoped private image reads and MP4 upload.

## Rendering constraints

- Duration: 15 seconds to 20 minutes.
- Segments: 1 to 80, at 15 or 30 seconds each.
- Source images: each segment must retain its original master image ID and Supabase storage path.
- Chromium GPU is disabled; the renderer uses CPU/software rendering only.
- Output: MP4 in the user's private `video-renders` bucket and a `project_assets` record.
- The monthly application stop limit is 2,900 reserved 9apes runner minutes.

The current capability flags intentionally keep Speechify dialogue validation and full rig-motion validation marked as unverified until a real production output is inspected. Do not interpret a passing code-contract test as proof of a completed MP4, synchronized dialogue, or natural body/vehicle motion.

## Local validation

```sh
node --check server.mjs
node --check run-job.mjs
node --test ../cpu-render-contract.test.js
```

The legacy HTTP listener remains in `server.mjs` only for compatibility and is not used by the production workflow. Do not deploy it as a persistent service or point the Pages Function to it.
