# QR code generator (Cloudflare Pages)

## URL format

    https://qr.example.com/<content>/<format>/<foreground>/<background>/<error correction>

| Part             | Values                          | Default |
|------------------|---------------------------------|---------|
| content          | base64url text, or `~` + plain text | required |
| format           | svg, png, jpg, gif              | svg     |
| foreground       | hex colour, no #                | 000000  |
| background       | hex colour, no #                | FFFFFF  |
| error correction | L (7%), M (15%), Q (25%), H (30%) | M     |

No margin is added around the code; add your own (at least 4 squares wide is the QR standard) when placing it.

Plain text: start the content with `~`. Only that first `~` is removed, so `~~abc` gives `~abc`.
Encode characters a URL path can't hold: space `%20`, `/` `%2F`, `?` `%3F`, `#` `%23`, `%` `%25`.

    /~Hello%20world/png             → "Hello world"
    /~%2B60123456789/svg            → "+60123456789"   (plain + also works)
    /~~tilde/svg                    → "~tilde"
    /aHR0cHM6Ly9tY2Noci5vcmc/png    → base64 for "https://mcchr.org"

Optional: `?size=20` = pixels per module (png/jpg/gif only, 1–50, default 10).
The homepage (`/`) has a form that builds these URLs for you.

Error correction = how much of the code can be damaged or covered and still scan.
If you'll add a logo yourself afterwards (e.g. in Canva), use Q or H and keep the logo small and centred.

## What's in the repo

    .gitignore
    .node-version            Node version for the Cloudflare build (22)
    README.md
    package.json
    package-lock.json
    wrangler.toml            Pages settings (output folder, compatibility flags)
    functions/[[path]].js    makes the QR codes
    public/_routes.json      tells Pages which paths are plain files vs. QR codes
    public/index.html        homepage form

## Cloudflare Pages settings

| Setting                | Value                                |
|------------------------|--------------------------------------|
| Framework preset       | None                                 |
| Build command          | `npm run build` (does nothing; can also be left empty) |
| Build output directory | `public`                             |
| Root directory         | (leave empty)                        |
