// renders_raw/*.png -> public/img/<name>[-<width>].webp (alpha kept), public/og.jpg
import { readdir, mkdir } from "node:fs/promises";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const src = join(root, "renders_raw");
const out = join(root, "public", "img");
await mkdir(out, { recursive: true });

const WIDTHS = { hero: [960, 1600, 2400], kit: [480, 960], part: [480, 900], detail: [800, 1600] };
const files = (await readdir(src)).filter((f) => f.endsWith(".png") && !f.startsWith("_"));
for (const f of files) {
  const name = f.replace(/\.png$/, "");
  const widths = WIDTHS[name.split("_")[0]] ?? [960];
  const img = sharp(join(src, f));
  const { width } = await img.metadata();
  for (const w of widths) {
    const target = Math.min(w, width);
    const suffix = w === widths[widths.length - 1] ? "" : `-${w}`;
    await img.clone().resize({ width: target }).webp({ quality: 82, alphaQuality: 90, effort: 5 }).toFile(join(out, `${name}${suffix}.webp`));
  }
  console.log(name, widths.join("/"));
}

// Open Graph card: the day hero on the site background
await sharp(join(src, "hero_day.png"))
  .flatten({ background: "#d7dadf" })
  .resize({ width: 1200, height: 630, fit: "cover", position: "centre" })
  .jpeg({ quality: 84, mozjpeg: true })
  .toFile(join(root, "public", "og.jpg"));
console.log("og.jpg");
