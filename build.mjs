// Indexes logos in public/images and writes public/_logos/index.json
// plus a normalised PNG per logo (used for png/jpg/gif output).
import fs from 'fs';
import path from 'path';

const SRC = 'public/images', OUT = 'public/_logos';
const EXT = /\.(png|jpe?g|gif|webp|svg|avif)$/i;

let sharp = null;
try { sharp = (await import('sharp')).default; } catch { console.warn('sharp not available: only PNG logos will appear in png/jpg/gif output'); }

fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(OUT, { recursive: true });

const files = (fs.existsSync(SRC) ? fs.readdirSync(SRC) : [])
  .filter((f) => EXT.test(f) && !f.startsWith('.'))
  .sort((a, b) => a.localeCompare(b, 'en', { sensitivity: 'base', numeric: true }));

const logos = [];
for (const [i, file] of files.entries()) {
  const png = `${i}.png`, src = path.join(SRC, file), dst = path.join(OUT, png);
  try {
    if (sharp) {
      const { data, info } = await sharp(src, { density: 300 })
        .resize(512, 512, { fit: 'inside', withoutEnlargement: !/\.svg$/i.test(file) })
        .ensureAlpha().raw().toBuffer({ resolveWithObject: true });
      const removed = removeBackground(data, info.width, info.height);
      await sharp(data, { raw: { width: info.width, height: info.height, channels: 4 } }).png().toFile(dst);
      if (removed) console.log(`  ${file}: solid background made transparent`);
    } else if (/\.png$/i.test(file)) {
      fs.copyFileSync(src, dst);
    }
    logos.push({ file, png });
    console.log(`logo: ${file}`);
  } catch (e) {
    console.warn(`skipped ${file}: ${e.message}`);
  }
}
fs.writeFileSync(path.join(OUT, 'index.json'), JSON.stringify(logos, null, 2));
console.log(`${logos.length} logo(s) indexed`);

// If a logo has a solid background (e.g. a white square around a round logo), make the
// background transparent by flood-filling from the edges. Enclosed areas of the same colour
// (like white shapes inside the logo) are kept because the fill can't reach them.
function removeBackground(px, w, h, tol = 40) {
  const at = (x, y) => (y * w + x) * 4;
  const corners = [at(0, 0), at(w - 1, 0), at(0, h - 1), at(w - 1, h - 1)];
  if (corners.some((i) => px[i + 3] < 250)) return false; // already transparent
  const ref = corners[0];
  const near = (i) => Math.abs(px[i] - px[ref]) + Math.abs(px[i + 1] - px[ref + 1]) + Math.abs(px[i + 2] - px[ref + 2]) <= tol && px[i + 3] > 0;
  if (!corners.every(near)) return false; // corners differ: not a solid background
  const seen = new Uint8Array(w * h), stack = [];
  for (let x = 0; x < w; x++) stack.push(x, 0, x, h - 1);
  for (let y = 0; y < h; y++) stack.push(0, y, w - 1, y);
  while (stack.length) {
    const y = stack.pop(), x = stack.pop(), k = y * w + x;
    if (x < 0 || y < 0 || x >= w || y >= h || seen[k]) continue;
    seen[k] = 1;
    if (!near(k * 4)) continue;
    px[k * 4 + 3] = 0;
    stack.push(x + 1, y, x - 1, y, x, y + 1, x, y - 1);
  }
  return true;
}
