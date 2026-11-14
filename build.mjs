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
      await sharp(src, { density: 300 })
        .resize(512, 512, { fit: 'inside', withoutEnlargement: !/\.svg$/i.test(file) })
        .ensureAlpha().png().toFile(dst);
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
