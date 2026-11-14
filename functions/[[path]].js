// QR code generator — Cloudflare Pages Function (handles every path except those excluded in public/_routes.json)
// URL: /<base64url content>/<svg|png|jpg|gif>/<fg hex>/<bg hex>/<logo file name | none>
//      /<error correction: auto|L|M|Q|H>
// Logo defaults to the first file (alphabetically) in /images; "none" gives a plain code.
// Error correction "auto" = M without a logo, H with a logo. With a logo, L and M are raised to Q.
// Optional query: ?size=<pixels per module, 1-50, default 10>
import qrcode from 'qrcode-generator';
import jpeg from 'jpeg-js';


const FORMATS = { svg: 'image/svg+xml', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif' };
const QUIET = 4;          // quiet zone, in modules (QR spec minimum)
const LOGO_RATIO = 0.22;  // logo box width as a share of the code width (~5% of area; EC level H tolerates ~30%)

export async function onRequestGet({ request, env }) {
  return handle(request, env);
}

async function handle(request, env) {
  const url = new URL(request.url);
  const parts = url.pathname.split('/').filter(Boolean);
  if (parts.length === 0) return env.ASSETS.fetch(request); // home page

  // 1. Decode content
  let text;
  try { text = b64urlDecode(parts[0]); } catch { return bad('Content is not valid base64/base64url.'); }
  if (!text) return bad('Content is empty.');

  // 2. Options
  const fmt = (parts[1] || 'svg').toLowerCase();
  if (!FORMATS[fmt]) return bad('Format must be svg, png, jpg or gif.');
  const fg = parseHex(parts[2] || '000000');
  const bg = parseHex(parts[3] || 'FFFFFF');
  if (!fg || !bg) return bad('Colours must be hex, e.g. 000000 or F0F.');
  const ec = (parts[5] || 'auto').toUpperCase();
  if (!['AUTO', 'L', 'M', 'Q', 'H'].includes(ec)) return bad('Error correction must be auto, L, M, Q or H.');
  const scale = clamp(parseInt(url.searchParams.get('size') || '10', 10) || 10, 1, 50);

  // 3. Logo: original file for SVG output, normalised PNG (made at build time) for raster output
  const entry = await pickLogo(env, url, parts[4]);
  if (entry === undefined) return bad('Unknown logo. Use a file name from /images or "none".');
  let logoSvg = null, logoImg = null;
  if (entry) {
    try {
      // Decoded PNG is always loaded: it's drawn in raster output and gives the logo's shape for the cut-out
      const pngBytes = await fetchBytes(env, url, '/_logos/' + entry.png);
      logoImg = await decodePng(pngBytes);
      // SVG output: embed vector logos as-is; other logos use the cleaned-up PNG (background removed)
      if (fmt === 'svg') logoSvg = /\.svg$/i.test(entry.file)
        ? { bytes: await fetchBytes(env, url, '/images/' + encodeURIComponent(entry.file)), mime: 'image/svg+xml' }
        : { bytes: pngBytes, mime: 'image/png' };
    } catch { /* fall back to a plain code */ }
  }
  const hasLogo = fmt === 'svg' ? !!(logoSvg && logoImg) : !!logoImg;

  // 4. Build QR matrix (high error correction when a logo covers the centre)
  let qr;
  try {
    // A logo hides ~5% of the code, so at least Q (25% recoverable) is enforced when one is shown
    const level = ec === 'AUTO' ? (hasLogo ? 'H' : 'M') : hasLogo && (ec === 'L' || ec === 'M') ? 'Q' : ec;
    qr = qrcode(0, level);
    qr.addData(text, 'Byte');
    qr.make();
  } catch { return bad('Content too long for a QR code.'); }
  const n = qr.getModuleCount();

  // Logo box in modules, centred. Nothing is cleared: the logo is simply pasted on top,
  // so the code shows through any transparent parts of the image.
  let box = null;
  if (hasLogo) {
    let k = Math.round(n * LOGO_RATIO);
    if ((n - k) % 2) k++;
    box = { o: (n - k) / 2, k };
  }

  let body;
  if (fmt === 'svg') {
    body = renderSvg(qr, n, fg, bg, box, logoSvg);
  } else {
    const img = rasterise(qr, n, scale, fg, bg, box, logoImg);
    if (fmt === 'png') body = await encodePng(img);
    else if (fmt === 'gif') body = encodeGif(img, fg, bg);
    else body = jpeg.encode(img, 92).data;
  }

  return new Response(body, {
    headers: {
      'content-type': FORMATS[fmt],
      'cache-control': 'public, max-age=300',
      'access-control-allow-origin': '*',
    },
  });
}

// ---------- helpers ----------
const bad = (msg) => new Response(msg + '\n', { status: 400, headers: { 'content-type': 'text/plain' } });
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

function b64urlDecode(s) {
  s = decodeURIComponent(s).replace(/-/g, '+').replace(/_/g, '/').replace(/\s/g, '');
  while (s.length % 4) s += '=';
  // Return the raw bytes as a binary string: the QR library encodes each char code as one byte,
  // so UTF-8 content is passed through untouched.
  return atob(s);
}

function parseHex(h) {
  h = h.replace(/^#/, '');
  if (/^[0-9a-f]{3}$/i.test(h)) h = h.split('').map((c) => c + c).join('');
  if (!/^[0-9a-f]{6}$/i.test(h)) return null;
  return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16));
}
const hexStr = (c) => c.map((v) => v.toString(16).padStart(2, '0')).join('');

// Returns the logo entry, null for no logo, or undefined if the name is unknown
async function pickLogo(env, url, name) {
  let list = [];
  try {
    const res = await env.ASSETS.fetch(new URL('/_logos/index.json', url.origin));
    if (res.ok && (res.headers.get('content-type') || '').includes('json')) list = await res.json();
  } catch { list = []; }
  if (name === undefined || name === '') return list[0] || null;
  name = decodeURIComponent(name);
  if (name.toLowerCase() === 'none') return null;
  return list.find((l) => l.file === name) || list.find((l) => l.file.toLowerCase() === name.toLowerCase());
}

async function fetchBytes(env, url, p) {
  const res = await env.ASSETS.fetch(new URL(p, url.origin));
  if (!res.ok) throw new Error('missing ' + p);
  return new Uint8Array(await res.arrayBuffer());
}


const LOGO_PAD = 0; // logo fills its box (add a border in the image itself if wanted)

// ---------- SVG ----------
function renderSvg(qr, n, fg, bg, box, logoSvg) {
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
  let logo = '';
  if (box) {
    const pad = LOGO_PAD;
    const x = box.o + QUIET + pad, s = box.k - pad * 2;
    const b64 = btoa(Array.from(logoSvg.bytes, (b) => String.fromCharCode(b)).join(''));
    logo = `<image x="${x}" y="${x}" width="${s}" height="${s}" preserveAspectRatio="xMidYMid meet" href="data:${logoSvg.mime};base64,${b64}"/>`;
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" width="${size * 10}" height="${size * 10}" shape-rendering="crispEdges">` +
    `<rect width="${size}" height="${size}" fill="#${hexStr(bg)}"/>` +
    `<path d="${d}" fill="#${hexStr(fg)}"/>${logo}</svg>`;
}

// ---------- Raster ----------
function rasterise(qr, n, s, fg, bg, box, logo) {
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
  if (box && logo) {
    const pad = Math.round(s * LOGO_PAD);
    const bx = (box.o + QUIET) * s + pad, bs = box.k * s - pad * 2;
    const f = Math.min(bs / logo.width, bs / logo.height);
    const lw = Math.max(1, Math.round(logo.width * f)), lh = Math.max(1, Math.round(logo.height * f));
    const ox = bx + Math.floor((bs - lw) / 2), oy = bx + Math.floor((bs - lh) / 2);
    for (let y = 0; y < lh; y++) {
      for (let x = 0; x < lw; x++) {
        const p = sampleBilinear(logo, (x + 0.5) / f - 0.5, (y + 0.5) / f - 0.5);
        const a = p[3] / 255, i = ((oy + y) * W + (ox + x)) * 4;
        for (let k = 0; k < 3; k++) data[i + k] = Math.round(p[k] * a + data[i + k] * (1 - a));
      }
    }
  }
  return { width: W, height: W, data };
}

function sampleBilinear(img, fx, fy) {
  const { width: w, height: h, data } = img;
  fx = clamp(fx, 0, w - 1); fy = clamp(fy, 0, h - 1);
  const x0 = Math.floor(fx), y0 = Math.floor(fy), x1 = Math.min(x0 + 1, w - 1), y1 = Math.min(y0 + 1, h - 1);
  const tx = fx - x0, ty = fy - y0, out = [0, 0, 0, 0];
  for (let k = 0; k < 4; k++) {
    const a = data[(y0 * w + x0) * 4 + k], b = data[(y0 * w + x1) * 4 + k];
    const c = data[(y1 * w + x0) * 4 + k], d = data[(y1 * w + x1) * 4 + k];
    out[k] = (a * (1 - tx) + b * tx) * (1 - ty) + (c * (1 - tx) + d * tx) * ty;
  }
  return out;
}

// ---------- PNG encode / decode (uses built-in Compression Streams) ----------
async function zlib(bytes, mode) {
  const stream = new Blob([bytes]).stream().pipeThrough(mode === 'inflate' ? new DecompressionStream('deflate') : new CompressionStream('deflate'));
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

// Decodes non-interlaced PNGs (greyscale, RGB, palette, +alpha; 8-bit, or 1/2/4-bit palette/grey)
async function decodePng(buf) {
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  let p = 8, width, height, depth, ctype, interlace, plte = null, trns = null; const idat = [];
  while (p < buf.length) {
    const len = dv.getUint32(p), type = String.fromCharCode(...buf.subarray(p + 4, p + 8)), body = buf.subarray(p + 8, p + 8 + len);
    if (type === 'IHDR') { width = dv.getUint32(p + 8); height = dv.getUint32(p + 12); depth = body[8]; ctype = body[9]; interlace = body[12]; }
    else if (type === 'PLTE') plte = body;
    else if (type === 'tRNS') trns = body;
    else if (type === 'IDAT') idat.push(body);
    else if (type === 'IEND') break;
    p += 12 + len;
  }
  if (interlace) throw new Error('interlaced PNG not supported');
  if (depth === 16) throw new Error('16-bit PNG not supported');
  const channels = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[ctype];
  const bpp = Math.max(1, (channels * depth) >> 3), stride = (width * channels * depth + 7) >> 3;
  const raw = await zlib(concat(idat), 'inflate');
  const px = new Uint8Array(stride * height);
  for (let y = 0; y < height; y++) {
    const f = raw[y * (stride + 1)], src = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1)), row = y * stride;
    for (let x = 0; x < stride; x++) {
      const a = x >= bpp ? px[row + x - bpp] : 0, b = y ? px[row - stride + x] : 0, c = x >= bpp && y ? px[row - stride + x - bpp] : 0;
      let v = src[x];
      if (f === 1) v += a; else if (f === 2) v += b; else if (f === 3) v += (a + b) >> 1;
      else if (f === 4) { const pp = a + b - c, pa = Math.abs(pp - a), pb = Math.abs(pp - b), pc = Math.abs(pp - c); v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c; }
      px[row + x] = v & 255;
    }
  }
  const out = new Uint8Array(width * height * 4);
  const sample = (row, i) => depth === 8 ? px[row + i] : (px[row + ((i * depth) >> 3)] >> (8 - depth - ((i * depth) & 7))) & ((1 << depth) - 1);
  for (let y = 0; y < height; y++) {
    const row = y * stride;
    for (let x = 0; x < width; x++) {
      const o = (y * width + x) * 4;
      if (ctype === 3) { const i = sample(row, x); out.set([plte[i * 3], plte[i * 3 + 1], plte[i * 3 + 2], trns && i < trns.length ? trns[i] : 255], o); }
      else if (ctype === 0) { const g = sample(row, x) * (255 / ((1 << depth) - 1)); out.set([g, g, g, 255], o); }
      else if (ctype === 4) { const g = px[row + x * 2]; out.set([g, g, g, px[row + x * 2 + 1]], o); }
      else if (ctype === 2) out.set([px[row + x * 3], px[row + x * 3 + 1], px[row + x * 3 + 2], 255], o);
      else out.set(px.subarray(row + x * 4, row + x * 4 + 4), o);
    }
  }
  return { width, height, data: out };
}

// ---------- GIF encode (palette: bg, fg, then 6x6x6 colour cube for the logo) ----------
function encodeGif({ width, height, data }, fg, bg) {
  const pal = new Uint8Array(256 * 3);
  pal.set(bg, 0); pal.set(fg, 3);
  for (let i = 0; i < 216; i++) pal.set([Math.floor(i / 36) * 51, Math.floor(i / 6) % 6 * 51, i % 6 * 51], (i + 2) * 3);
  const idx = new Uint8Array(width * height);
  for (let i = 0; i < idx.length; i++) {
    const r = data[i * 4], g = data[i * 4 + 1], b = data[i * 4 + 2];
    if (r === bg[0] && g === bg[1] && b === bg[2]) idx[i] = 0;
    else if (r === fg[0] && g === fg[1] && b === fg[2]) idx[i] = 1;
    else idx[i] = 2 + Math.round(r / 51) * 36 + Math.round(g / 51) * 6 + Math.round(b / 51);
  }
  const out = [];
  const u16 = (v) => out.push(v & 255, v >> 8);
  out.push(...'GIF89a'.split('').map((c) => c.charCodeAt(0)));
  u16(width); u16(height); out.push(0xf7, 0, 0); // global colour table, 256 entries
  out.push(...pal);
  out.push(0x2c); u16(0); u16(0); u16(width); u16(height); out.push(0);
  out.push(8); // LZW min code size
  const lzw = lzwEncode(idx, 8);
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
