# QR generator for Cloudflare Pages

URL format:

    https://qr.example.com/<base64url content>/<svg|png|jpg|gif>/<fg hex>/<bg hex>

Defaults: `svg`, `000000`, `FFFFFF`. Optional `?size=N` = pixels per module for png/jpg/gif (1–50, default 10).

Examples (content = `https://engagemedia.org`):

    /aHR0cHM6Ly9lbmdhZ2VtZWRpYS5vcmc
    /aHR0cHM6Ly9lbmdhZ2VtZWRpYS5vcmc/png
    /aHR0cHM6Ly9lbmdhZ2VtZWRpYS5vcmc/png/1a237e/fff8e1?size=20

Use **base64url** (`-` and `_` instead of `+` and `/`, padding optional). Standard base64 can contain `/`, which breaks the path.
Encode in a shell: `printf '%s' 'your text' | base64 | tr '+/' '-_' | tr -d '=\n'`

## Logo
Drop a `logo.png` into `public/` and redeploy. When present, the code switches to error-correction level H (≈30% recoverable),
clears a centred square ≈22% of the code's width (≈5% of its area) and draws the logo there with padding.
No `logo.png` → plain code at level M. Transparent PNGs work best; avoid interlaced or 16-bit PNGs (they're skipped for raster output).

## Deploy
Option A — Git: push this folder to GitHub, then Cloudflare dashboard → Workers & Pages → Create → Pages → Connect to Git.
Build command: `npm install` (or leave empty), output directory: `public`.

Option B — CLI:

    npm install
    npx wrangler login
    npx wrangler pages deploy

Then add your custom domain (e.g. qr.example.com) under the Pages project → Custom domains.

Local test: `npx wrangler pages dev` → http://localhost:8788
