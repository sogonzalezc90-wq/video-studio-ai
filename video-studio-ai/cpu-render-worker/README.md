# VIDEO STUDIO AI — 9apes CPU renderer

The production 9apes path is a one-shot GitHub Actions job that runs the existing 2D film renderer in headless Chromium on a self-hosted Linux CPU runner. It does not use Wan, Kaggle, a neural video model, CUDA, NVIDIA, or a GPU.

## Production path

1. Cloudflare authenticates the user and verifies ownership of the Supabase project.
2. The app writes a durable row to `public.video_jobs`, stores the short-lived user session in the private Supabase schema, and reserves the approved monthly runner-minute budget.
3. Cloudflare dispatches `.github/workflows/9apes-on-demand-cpu-render.yml` with the job UUID.
4. The workflow is assigned to the self-hosted runner label `9apes-2vcpu-ubuntu-2404`.
5. `run-job.mjs` claims the queued job and calls the existing `VSAFilmRenderer` through Playwright/Chromium with GPU disabled.
6. The final MP4 is uploaded to the user's private `video-renders` bucket and registered in `project_assets`.

The workflow's HTTP dispatch response only confirms that GitHub accepted the workflow request. It does not prove that a 9apes runner was assigned, that rendering began, or that an MP4 was completed. Those states must be verified from the job row and the Actions run.

## Startup optimization in this pilot

The workflow restores cached `node_modules`, Playwright's Chromium browser, and npm's download cache. It now checks whether the exact Playwright version and browser executable are already present before installing them. Chromium OS prerequisites are checked with `ldd`; `playwright install-deps chromium` runs only if shared libraries are missing, rather than on every warm run.

The workflow no longer deletes `node_modules` before the cache action saves its contents. This allows the dependency cache to be saved on runners where the workspace persists. Ephemeral 9apes runners still depend on the Actions cache being restored on the next job.

Each run writes two separate measurements to the Actions job summary:
- Supabase job creation to runner start (queue/allocation delay).
- The one-shot render command duration (render plus upload).

These measurements let us identify whether the delay is caused by runner allocation, environment setup, rendering, or upload. They are not a promise that every video will finish in 2–3 minutes.

## Runtime requirements

- Linux x86_64 with Node.js 22+
- 8 GB RAM minimum recommended; 12 GB is the target for long projects
- Playwright 1.58.2 and Chromium
- Outbound HTTPS access to the configured Cloudflare Pages and Supabase origins
- GitHub Actions runner registered with the exact 9apes label above

## Secrets and variables

GitHub Actions secrets:
- `SUPABASE_URL`
- `SUPABASE_ANON_KEY`
- `SUPABASE_SERVICE_ROLE_KEY`

GitHub Actions variable:
- `APP_ORIGIN` (HTTPS Cloudflare Pages origin for the exact renderer version being tested)

Cloudflare Pages secret:
- `GITHUB_ACTIONS_DISPATCH_TOKEN`

Never expose the service-role key or dispatch token in browser JavaScript, prompts, logs, or public artifacts. The render worker uses the verified user's short-lived session for private master-image reads and MP4 upload; the service-role key is confined to workflow-side Supabase job bookkeeping and is not injected into the browser renderer.

## CPU rendering behavior and limits

The renderer preserves the project's exact master images and uses the existing 2D motion, rig, and audio pipelines. Chromium is launched with `--disable-gpu`; SwiftShader is only a software implementation. This pilot does not add neural video generation or change the project's 2D-only production rules.

The runner currently has 2 vCPU and a one-job-per-run execution model. A 2-vCPU runner cannot be assumed to finish a 15–20 minute film in 2–3 minutes. The short-clip time observed by the user in TAAFT is a comparison target, not a transferable benchmark: TAAFT does not disclose its underlying video model or infrastructure. A public hands-on report measured 480×864 at 24 fps for one vertical 8-second sample and also observed a shared queue; results vary by load and account. See https://terryl.in/en/blog/theresanaiforthat-video-generator.

Do not increase concurrency until measurements show the actual CPU/RAM headroom and the 9apes account's runner capacity. Concurrent renders on one 2-vCPU machine can make every render slower and risk out-of-memory failures.

## Validation boundary

The repository contains the one-shot production runner and a separate HTTP worker prototype (`server.mjs`). The HTTP prototype is not the active 9apes Actions dispatch path and must not be represented as a deployed persistent service. Do not configure `CPU_RENDER_URL` or `CPU_RENDER_TOKEN` for the one-shot workflow.

Do not claim production validation until the Actions workflow has completed successfully, the corresponding Supabase job is `completed`, and the private MP4 can be played back and checked for expected video, audio, dialogue, and actual rig motion.
