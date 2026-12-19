# QR code generator (Cloudflare Pages)

## URL format

    https://qr.example.com/<content>/<foreground>/<background>/<error correction>.<format>

| Part             | Values                              | Default  |
|------------------|-------------------------------------|----------|
| content          | base64url text, or `~` + plain text | required |
| foreground       | hex colour, no #                    | 000000   |
| background       | hex colour, no #                    | FFFFFF   |
| error correction | L (7%), M (15%), Q (25%), H (30%)   | M        |
| format           | `.svg`, `.png`, `.jpg`, `.gif`      | required |

The URL always ends with the file extension. Parts after the content can be left off from the end:

    /aHR0cHM6Ly9leGFtcGxlLmNvbQ.svg                  → defaults: black on white, M
    /aHR0cHM6Ly9leGFtcGxlLmNvbQ/1a237e.png           → blue on white, M
    /aHR0cHM6Ly9leGFtcGxlLmNvbQ/1a237e/fff8e1/H.jpg  → everything set

No margin is added around the code; add your own (at least 4 squares wide is the QR standard) when placing it.

Plain text: start the content with `~`. Only that first `~` is removed, so `~~abc` gives `~abc`.
Encode characters a URL path can't hold: space `%20`, `/` `%2F`, `?` `%3F`, `#` `%23`, `%` `%25`.
If the content is the last part, the extension still goes after it, even if the text has its own dot:

    /~Hello%20world.png             → "Hello world"
    /~%2B60123456789.svg            → "+60123456789"   (plain + also works)
    /~~tilde.svg                    → "~tilde"
    /~example.com.svg               → "example.com"

Optional: `?square=20` = pixels per square of the code (png/jpg/gif only, 1–50, default 10).
The final image width is the number of squares across × this value, so it grows with longer content.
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
    public/index.html        homepage form (styled to match mcchr.org)
    public/robots.txt        tells all search engines not to crawl the site

## Cloudflare Pages settings

| Setting                | Value                                |
|------------------------|--------------------------------------|
| Framework preset       | None                                 |
| Build command          | `npm run build` (does nothing; can also be left empty) |
| Build output directory | `public`                             |
| Root directory         | (leave empty)                        |

## Building URLs in PHP

```php
// base64url: safe for any content
function qr_b64url(string $text): string {
    return rtrim(strtr(base64_encode($text), '+/', '-_'), '=');
}

// plain text: "~" + rawurlencode (not urlencode, which turns spaces into "+")
function qr_plain(string $text): string {
    return '~' . rawurlencode($text);
}

echo 'https://qr.example.com/' . qr_b64url('https://example.com') . '/000000/ffffff/M.png';
// https://qr.example.com/aHR0cHM6Ly9leGFtcGxlLmNvbQ/000000/ffffff/M.png
```

Rules for base64: replace `+` with `-` and `/` with `_` (a `/` would break the path), padding `=` is optional,
don't urlencode the result again, and make sure the text is UTF-8.

### Line breaks (e.g. a vCard)
Use real line breaks in the PHP string ("\r\n" in double quotes). Both helpers carry them through:
`qr_plain()` turns them into `%0D%0A`, `qr_b64url()` encodes them inside the base64.

```php
$vcf = "BEGIN:VCARD\r\nVERSION:3.0\r\nFN:Jane Doe\r\nTEL:+60123456789\r\nEND:VCARD";

$plain  = 'https://qr.example.com/' . qr_plain($vcf)  . '.svg';
$base64 = 'https://qr.example.com/' . qr_b64url($vcf) . '.svg';
```

vCard officially uses `\r\n` (CRLF) line endings; most phones also accept plain `\n`.
By hand in a URL, a line break is `%0D%0A` (or `%0A`).
