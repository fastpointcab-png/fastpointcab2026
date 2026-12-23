# FastPointCab Cloudflare Workers migration

This migration changes hosting/runtime only. The existing Vercel configuration remains in [vercel.json](./vercel.json) for rollback; no DNS, Vercel project, Google Apps Script, or production integration was changed.

## Cloudflare configuration

- Worker entry point: `worker.ts`
- Wrangler config: `wrangler.toml`
- Static output: `dist/` from `npm run build`
- SPA fallback: Cloudflare Static Assets `not_found_handling = "single-page-application"`
- API routing: `/api/*` is handled by the Worker before Static Assets
- CDN caching: `/assets/*` is immutable for one year; `/images/*` is cached for seven days
- API caching: all API responses are `no-store`
- Compatibility: `nodejs_compat` is enabled for the existing HMAC implementation

## Required names

Set the following as Cloudflare Worker secrets or build variables. Values are intentionally not included here.

### Worker secrets

- `GOOGLE_SCRIPT_URL`
- `BREVO_API_KEY`
- `BREVO_SENDER_EMAIL` (optional; defaults to the existing verified sender)
- `VISITOR_TRACKING_URL`
- `VISITOR_TRACKING_SECRET`
- `DEVICE_SIGNING_SECRET`
- `BLOCKED_DEVICE_IDS`
- `BLOCKED_FINGERPRINTS`

### Vite build variable

- `VITE_GOOGLE_MAPS_API_KEY`

The Cloudflare Worker prefers the private `GOOGLE_SCRIPT_URL` binding and falls back to the existing `VITE_GOOGLE_SCRIPT_URL` binding for compatibility. Set one of these as a Cloudflare Worker runtime variable; a Vite build variable alone is not available to Worker requests. Do not put private credentials in any `VITE_*` variable.

## GitHub-to-Cloudflare settings

In Cloudflare Workers & Pages, connect the repository with:

- Root directory: repository root
- Build command: `npm ci && npm run build`
- Deploy command: `npx wrangler deploy`
- Output directory: `dist`
- Production branch: the existing production branch
- Add the Worker secrets in the Cloudflare dashboard; add `VITE_GOOGLE_MAPS_API_KEY` as a build environment variable

Use a preview or temporary `workers.dev` deployment for verification. Do not change the existing custom-domain DNS until the verification checklist is complete.

## Local verification

```text
npm ci
npm run typecheck
npm test
npm run build
npx wrangler dev --local
```

The API tests use mocks and do not create real Sheets rows or Brevo messages. Test the real integrations only with isolated test data and temporary secrets. `wrangler deploy --dry-run` validates the asset upload and Worker bindings without deploying.

## Runtime changes

- Added `worker.ts`, a Fetch-native Cloudflare entry point that adapts the existing API contracts to the Workers runtime.
- Added `api/runtime.ts` for request/response types and per-request environment bindings.
- API handlers now accept Cloudflare bindings explicitly; legacy default exports remain compatible with the existing Node tests and Vercel rollback.
- Replaced Vercel-only visitor IP logic with the validated `CF-Connecting-IP` header. Client JSON and arbitrary forwarded headers are not trusted, and both IPv4 and IPv6 are accepted.
- Removed the unused `@vercel/functions` dependency.

## Rollback

Keep the current Vercel project and [vercel.json](./vercel.json) unchanged. If Cloudflare verification fails, leave DNS on Vercel and redeploy the existing Vercel project. No migration file changes the production domain automatically.
