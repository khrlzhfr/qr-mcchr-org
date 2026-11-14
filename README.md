# QR code generator (Cloudflare Pages)

## URL format

    https://qr.example.com/<content>/<format>/<foreground>/<background>/<logo>

| Part       | Values                                     | Default                   |
|------------|--------------------------------------------|---------------------------|
| content    | base64url-encoded text                     | required                  |
| format     | svg, png, jpg, gif                         | svg                       |
| foreground | hex colour, no #                           | 000000                    |
| background | hex colour, no #                           | FFFFFF                    |
| logo       | a file name from public/images, or `none`  | first file alphabetically |

Optional: `?size=20` = pixels per module (png/jpg/gif only).
The homepage (`/`) has a form that builds these URLs for you.

## What's in the repo

    .gitignore
    .node-version            Node version for the Cloudflare build (22)
    README.md
    build.mjs                lists the logos for the form (runs during the Cloudflare build)
    package.json
    package-lock.json
    wrangler.toml            Pages settings (output folder, compatibility flags)
    functions/[[path]].js    makes the QR codes
    public/_routes.json      tells Pages which paths are plain files vs. QR codes
    public/index.html        homepage form
    public/images/           your logos go here

## Cloudflare Pages settings

| Setting                | Value           |
|------------------------|-----------------|
| Framework preset       | None            |
| Build command          | `npm run build` |
| Build output directory | `public`        |
| Root directory         | (leave empty)   |

## Adding or removing logos
Add/remove files in `public/images/` (png, jpg, svg, gif, webp), commit, push.
Pages rebuilds automatically and the dropdown updates.
The dropdown is alphabetical; prefix names with numbers (`01-...`) to choose the default.
