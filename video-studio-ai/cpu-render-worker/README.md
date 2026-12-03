# VIDEO STUDIO AI — CPU render worker

This service runs the existing browser-based 2D film renderer in headless Chromium on a remote CPU host. It does not use Wan, Kaggle, a neural video model, CUDA, NVIDIA, or a GPU.

## Runtime requirements

The application library now resolves project names locally when listing private assets. The semantic API requests JSON-object output from Gemma, disables internal reasoning text for this structured response, and validates balanced JSON before building the production manifest.

- Linux x86_64 or ARM64 with Node.js 22+
- 8 GB RAM minimum recommended; 12 GB is the target for long projects
- Chromium dependencies required by Playwright
- Outbound HTTPS access to the configured Cloudflare Pages and Supabase origins
- A reverse proxy terminating HTTPS in front of this service

## Environment

- `PORT` (default 8788)
- `APP_ORIGIN` (exact HTTPS origin for the VIDEO STUDIO AI Pages app)
- `SUPABASE_URL`
- `SUPABASE_ANON_KEY` (public project key; never a service-role key)
- `CPU_WORKER_TOKEN` (long random secret shared only with the Cloudflare Pages Function)

Do not put a Supabase service-role key on this worker. The worker receives a user's short-lived Supabase session token from the authenticated Cloudflare proxy and uses the user's RLS permissions for project checks, private image reads, and MP4 upload.

## Install and run

```sh
npm install --no-audit --no-fund
npx playwright install --with-deps chromium
npm start
```

Expose the service only through HTTPS and restrict inbound access to the Cloudflare proxy. Never expose port 8788 directly to the public internet.

## Deployment boundary

This worker is an HTTP service that must remain running behind HTTPS. 9apes provides temporary GitHub Actions runners for jobs; it is not a persistent HTTP host and a workflow run cannot be used as `CPU_RENDER_URL` after the job ends. Use 9apes only for the validation workflow unless a separate durable runner/service design is implemented.

The worker queue and status map are in memory in this pilot. This rollout is intentionally fail-closed: the app will not spend image quota or start a render until a durable CPU host, secure HTTPS endpoint, worker secrets, and the required real-output checks are configured. A restart loses active and queued jobs. Do not expose the production button or promise long-form renders until the service has supervision, durable job state, and a measured memory/time budget. The UI now fails closed when the worker or the Supabase render-library migration is missing.

## API

- `GET /health`: non-sensitive liveness check
- `GET /v1/capabilities`: authenticated CPU-only capabilities
- `POST /v1/jobs`: authenticated job submission; requires the user's access token, refresh token, expiry, and a validated 2D manifest
- `GET /v1/jobs/:id`: authenticated job status

Only one Chromium render runs at a time. There is no application-imposed daily, weekly, or fixed-count limit on submitted videos, and the worker no longer rejects submissions after three waiting jobs. The queue and job state are still in memory in this pilot: restarting the process loses queued/status data. Because the queue is not durable, use a supervised persistent host and add durable job storage before treating bulk submissions as production-safe.

## Rendering behavior and limits

The worker reuses the same `VSAFilmRenderer`, `VSAMotionEngine`, rig engine, master-frame images, and existing audio pipeline from the deployed app. It renews private master-image signed URLs before rendering. It forces Chromium's GPU off and uses SwiftShader only as a software implementation.

The current renderer buffers the final MP4 and the offline audio mix in memory. Large 20-minute jobs can therefore use several gigabytes of RAM and may be slow on 2 OCPU. A real performance benchmark and a durable queue are required before claiming a weekly video quota.

The worker uploads the final MP4 to the user's `video-renders` bucket path using that user's session and returns a 24-hour signed URL. The user can download and then delete the video through the app.

The repository contains the CPU worker program, but no persistent Linux service is provisioned by this code. PR #6 contains a GitHub Actions workflow that requests a runner with the label `9apes-2vcpu-ubuntu-2404`; this does not prove that such a runner is registered or connected. Even when the temporary workflow runner executes, it must not be used as `CPU_RENDER_URL`: when its job ends, the runner process and temporary filesystem are gone. Provisioning a persistent service, process supervision, HTTPS ingress, and Cloudflare secrets remain separate infrastructure tasks. Do not describe the worker as deployed until its public health endpoint and authenticated capabilities endpoint pass from Cloudflare.

## Cloudflare Pages proxy configuration

Set these server-side environment variables for the Pages Functions deployment (never expose them to browser JavaScript):

- `CPU_RENDER_URL`: HTTPS base URL of the reverse-proxied CPU worker, without a trailing slash.
- `CPU_RENDER_TOKEN`: the same long random token configured as `CPU_WORKER_TOKEN` on the VM.

The existing `SUPABASE_URL` and `SUPABASE_ANON_KEY` must also be available to the Pages Function. The browser only calls `/api/cpu-render`; it never receives the worker secret.

For a safe pilot, first point `APP_ORIGIN` at the Cloudflare Pages preview that contains the exact same branch version of the renderer. Do not point it at production `main` until the PR has been reviewed and explicitly approved.
