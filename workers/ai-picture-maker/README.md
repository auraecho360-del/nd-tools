# ND TOOLS AI Picture Maker Worker

This is a separate Cloudflare Worker for the ND TOOLS picture generator. It does not overwrite the existing ND TOOLS AI/chat Worker.

## Endpoints

- `GET /health` — service health check
- `POST /generate` — accepts `{ "prompt": "..." }` and returns `{ "ok": true, "image": "data:image/jpeg;base64,..." }`

The Worker uses Cloudflare Workers AI model `@cf/black-forest-labs/flux-1-schnell`, validates prompt size, allows requests only from the ND TOOLS GitHub Pages origin, and applies a per-IP rate limit of 2 generation requests per 60 seconds (Cloudflare rate limits are approximate and location-scoped).

## Deployment

The Worker is deployed separately as `nd-tools-ai-picture-maker`, so it will not replace the existing `nd-tools` or `nd-tools-ai-backend` services.

The GitHub Actions workflow `.github/workflows/deploy-ai-picture-maker.yml` deploys it when manually run. Before running it, a repository owner must add these GitHub Actions secrets:

- `CLOUDFLARE_API_TOKEN` — a token with permission to deploy Workers and use the Workers AI binding.
- `CLOUDFLARE_ACCOUNT_ID` — the Cloudflare account ID that owns the `auraecho360.workers.dev` subdomain.

Never put these values in source files, commit them, or share them in chat.

**Usage and billing:** Workers AI usage is subject to the Cloudflare account's current plan, included allowance, and pricing. The account owner should review limits and billing controls before enabling public generation. Do not enable paid usage without the account owner's approval.

After the first successful deployment, the endpoint is:

`https://nd-tools-ai-picture-maker.auraecho360.workers.dev`

The ND TOOLS page calls its `/generate` endpoint.
