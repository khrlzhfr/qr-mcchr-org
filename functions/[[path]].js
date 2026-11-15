// QR code generator — Cloudflare Pages Function (handles every path except those excluded in public/_routes.json)
// URL: /<base64url content | ~plain text>/<fg hex>/<bg hex>/<error correction: L|M|Q|H>.<svg|png|jpg|gif>
// The file extension on the last part is required; fg, bg and error correction are optional
// (defaults 000000, FFFFFF, M), e.g. /<content>.svg or /<content>/1a237e.png
// Optional query: ?square=<pixels per square (module) for png/jpg/gif, 1-50, default 10>
import qrcode from 'qrcode-generator';
import jpeg from 'jpeg-js';

const FORMATS = { svg: 'image/svg+xml', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif' };
const QUIET = 0; // no margin around the code (add your own if needed)

// HEAD requests (used by link checkers and previews) get the same headers as GET
export const onRequestHead = (ctx) => onRequestGet(ctx);

export async function onRequestGet({ request, env }) {
  const url = new URL(request.url);
  const parts = url.pathname.split('/').filter(Boolean);
  if (parts.length === 0) return env.ASSETS.fetch(request); // home page

  // 0. File extension on the last part sets the format
  const m = parts[parts.length - 1].match(/^(.*)\.(svg|png|jpe?g|gif)$/i);
  if (!m) return bad('The URL must end with .svg, .png, .jpg or .gif');
  parts[parts.length - 1] = m[1];
  const fmt = m[2].toLowerCase();
  if (parts.length > 4) return bad('Too many parts. Use /<content>/<fg>/<bg>/<L|M|Q|H>.<svg|png|jpg|gif>');

  // 1. Content: "~" + plain text (URL-encoded), otherwise base64/base64url.
  //    Only the first "~" is the marker, so "~~abc" means the text "~abc".
  let raw, text;
  try { raw = decodeURIComponent(parts[0]); } catch { return bad('Content has invalid %-encoding.'); }
  if (raw.startsWith('~')) text = utf8Bytes(raw.slice(1));
  else {
    try { text = b64urlDecode(raw); } catch { return bad('Content is not valid base64/base64url. For plain text, start it with ~'); }
  }
  if (!text) return bad('Content is empty.');

  // 2. Options
  const fg = parseHex(parts[1] || '000000');
  const bg = parseHex(parts[2] || 'FFFFFF');
  if (!fg || !bg) return bad('Colours must be hex, e.g. 000000 or F0F.');
  const ec = (parts[3] || 'M').toUpperCase();
  if (!['L', 'M', 'Q', 'H'].includes(ec)) return bad('Error correction must be L, M, Q or H.');
  const scale = clamp(parseInt(url.searchParams.get('square') || '10', 10) || 10, 1, 50);

  // 3. QR matrix
  let qr;
  try {
    qr = qrcode(0, ec);
    qr.addData(text, 'Byte');
    qr.make();
  } catch { return bad('Content too long for a QR code.'); }
  const n = qr.getModuleCount();

  // 4. Render
  let body;
  if (fmt === 'svg') body = renderSvg(qr, n, fg, bg);
  else {
    const img = rasterise(qr, n, scale, fg, bg);
    if (fmt === 'png') body = await encodePng(img);
    else if (fmt === 'gif') body = encodeGif(img, fg, bg);
    else body = jpeg.encode(img, 92).data;
  }

  return new Response(body, {
    headers: {
      'content-type': FORMATS[fmt],
      // Same URL always gives the same image, so browsers can keep it for a year without re-checking
      'cache-control': 'public, max-age=31536000, immutable',
      'access-control-allow-origin': '*',
    },
  });
}

// ---------- helpers ----------
const bad = (msg) => new Response(msg + '\n', { status: 400, headers: { 'content-type': 'text/plain', 'cache-control': 'no-store' } });
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

// The QR library writes each char code as one byte, so content is passed as a "binary string"
// (one char per byte). Base64 already decodes to that; plain text is converted from UTF-8.
const utf8Bytes = (str) => Array.from(new TextEncoder().encode(str), (b) => String.fromCharCode(b)).join('');

function b64urlDecode(s) {
  s = s.replace(/-/g, '+').replace(/_/g, '/').replace(/\s/g, '');
  while (s.length % 4) s += '=';
  return atob(s);
}

function parseHex(h) {
  h = h.replace(/^#/, '');
  if (/^[0-9a-f]{3}$/i.test(h)) h = h.split('').map((c) => c + c).join('');
  if (!/^[0-9a-f]{6}$/i.test(h)) return null;
  return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16));
}
const hexStr = (c) => c.map((v) => v.toString(16).padStart(2, '0')).join('');

// ---------- SVG ----------
function renderSvg(qr, n, fg, bg) {
  const size = n + QUIET * 2;
  let d = '';
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      if (!qr.isDark(r, c)) continue;
      let w = 1; // merge horizontal runs
      while (c + w < n && qr.isDark(r, c + w)) w++;
      d += `M${c + QUIET} ${r + QUIET}h${w}v1h-${w}z`;
      c += w - 1;
    }
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" width="${size * 10}" height="${size * 10}" shape-rendering="crispEdges">` +
    `<rect width="${size}" height="${size}" fill="#${hexStr(bg)}"/>` +
    `<path d="${d}" fill="#${hexStr(fg)}"/></svg>`;
}

// ---------- Raster ----------
function rasterise(qr, n, s, fg, bg) {
  const W = (n + QUIET * 2) * s;
  const data = new Uint8Array(W * W * 4);
  for (let y = 0; y < W; y++) {
    const r = Math.floor(y / s) - QUIET;
    for (let x = 0; x < W; x++) {
      const c = Math.floor(x / s) - QUIET;
      const dark = r >= 0 && c >= 0 && r < n && c < n && qr.isDark(r, c);
      const col = dark ? fg : bg, i = (y * W + x) * 4;
      data[i] = col[0]; data[i + 1] = col[1]; data[i + 2] = col[2]; data[i + 3] = 255;
    }
  }
  return { width: W, height: W, data };
}

// ---------- PNG (uses the built-in CompressionStream) ----------
async function zlib(bytes, mode) {
  const stream = new Blob([bytes]).stream().pipeThrough(new CompressionStream('deflate'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; }
  return t;
})();
function crc32(buf) { let c = 0xffffffff; for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }

async function encodePng({ width, height, data }) {
  const raw = new Uint8Array((width * 3 + 1) * height);
  for (let y = 0, p = 0; y < height; y++) {
    raw[p++] = 0;
    for (let x = 0; x < width; x++) { const i = (y * width + x) * 4; raw[p++] = data[i]; raw[p++] = data[i + 1]; raw[p++] = data[i + 2]; }
  }
  const ihdr = new Uint8Array(13), dv = new DataView(ihdr.buffer);
  dv.setUint32(0, width); dv.setUint32(4, height); ihdr[8] = 8; ihdr[9] = 2; // 8-bit RGB
  const chunks = [chunk('IHDR', ihdr), chunk('IDAT', await zlib(raw, 'deflate')), chunk('IEND', new Uint8Array(0))];
  return concat([new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]), ...chunks]);
}
function chunk(type, body) {
  const out = new Uint8Array(12 + body.length), dv = new DataView(out.buffer);
  dv.setUint32(0, body.length);
  out.set([...type].map((c) => c.charCodeAt(0)), 4); out.set(body, 8);
  dv.setUint32(8 + body.length, crc32(out.subarray(4, 8 + body.length)));
  return out;
}
function concat(arrs) {
  const out = new Uint8Array(arrs.reduce((a, b) => a + b.length, 0));
  let o = 0; for (const a of arrs) { out.set(a, o); o += a.length; }
  return out;
}

// ---------- GIF (two colours: index 0 = background, 1 = foreground) ----------
function encodeGif({ width, height, data }, fg, bg) {
  const idx = new Uint8Array(width * height);
  for (let i = 0; i < idx.length; i++) idx[i] = data[i * 4] === fg[0] && data[i * 4 + 1] === fg[1] && data[i * 4 + 2] === fg[2] ? 1 : 0;
  const out = [];
  const u16 = (v) => out.push(v & 255, v >> 8);
  out.push(...'GIF89a'.split('').map((c) => c.charCodeAt(0)));
  u16(width); u16(height); out.push(0x80, 0, 0); // global colour table, 2 entries
  out.push(...bg, ...fg);
  out.push(0x2c); u16(0); u16(0); u16(width); u16(height); out.push(0);
  out.push(2); // LZW min code size
  const lzw = lzwEncode(idx, 2);
  for (let i = 0; i < lzw.length; i += 255) { const blk = lzw.subarray(i, i + 255); out.push(blk.length, ...blk); }
  out.push(0, 0x3b);
  return new Uint8Array(out);
}

function lzwEncode(pixels, minSize) {
  const clear = 1 << minSize, eoi = clear + 1, bytes = [];
  let size = minSize + 1, next = eoi + 1, dict = new Map(), cur = 0, bits = 0;
  const emit = (code) => { cur |= code << bits; bits += size; while (bits >= 8) { bytes.push(cur & 255); cur >>>= 8; bits -= 8; } };
  emit(clear);
  let prefix = pixels[0];
  for (let i = 1; i < pixels.length; i++) {
    const k = pixels[i], key = (prefix << 8) | k;
    if (dict.has(key)) { prefix = dict.get(key); continue; }
    emit(prefix);
    if (next < 4096) { dict.set(key, next++); if (next > (1 << size) && size < 12) size++; }
    else { emit(clear); dict = new Map(); size = minSize + 1; next = eoi + 1; }
    prefix = k;
  }
  emit(prefix); emit(eoi);
  if (bits > 0) bytes.push(cur & 255);
  return new Uint8Array(bytes);
}
