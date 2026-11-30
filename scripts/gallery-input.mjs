import { readFile, realpath, stat } from "node:fs/promises";
import { resolve, basename, sep } from "node:path";
import { canonicalURL } from "../dashboard-core.mjs";
import { publicImageURL, sanitizeGallery } from "../image-policy.mjs";

export function archiveGallery(record, archive) {
  const listing = canonicalURL(record.source, record.url);
  if (!listing || !archive || canonicalURL(record.source, archive.url) !== listing) return [];
  if (!["Roomies", "SOLO"].includes(record.source)) return [];
  const structured = (Array.isArray(archive.structured) ? archive.structured : []).flatMap((value) => {
    if (typeof value !== "string") return [value];
    try { return [JSON.parse(value)]; } catch { return []; }
  });
  const entry = structured.find((value) => value?.["@type"] === "RealEstateListing" &&
    (record.source === "SOLO" || canonicalURL(record.source, value.url) === listing));
  if (!entry) return [];
  const declared = Array.isArray(entry.image) ? entry.image : [entry.image];
  if (record.source === "SOLO") return sanitizeGallery(record.source, listing, declared);
  const anchor = publicImageURL(record.source, listing, declared[0]);
  if (!anchor) return [];
  const images = Array.isArray(archive.images) ? archive.images : [];
  const start = images.findIndex((image) =>
    publicImageURL(record.source, listing, image?.url) === anchor);
  if (start < 0 || !images[start].alt) return [anchor];
  // The archived main gallery precedes flags/maps/recommendations. Never scan
  // later "similar rooms" images, even when the advertiser has the same name.
  const gallery = [];
  for (const image of images.slice(start)) {
    if (image?.alt !== images[start].alt || !publicImageURL(record.source, listing, image.url)) break;
    gallery.push(image.url);
  }
  return sanitizeGallery(record.source, listing, [declared[0], ...gallery]);
}

export async function readGalleries(pool, directory) {
  const root = await realpath(directory);
  const galleries = new Map();
  const fingerprints = [];
  let archives = 0;
  for (const record of pool.records) {
    if (!["Roomies", "SOLO"].includes(record.source) || !record.detailArchive) continue;
    if (typeof record.detailArchive !== "string" || record.detailArchive.split(/[\\/]/).includes("..")) {
      throw new Error("Invalid private gallery archive reference");
    }
    const file = await realpath(resolve(root, basename(record.detailArchive)));
    if (!file.startsWith(`${root}${sep}`) || !file.endsWith(".json")) throw new Error("Archive outside the supplied gallery directory");
    const before = await stat(file);
    const archive = JSON.parse(await readFile(file, "utf8"));
    fingerprints.push([file, `${before.ino}:${before.size}:${before.mtimeMs}`]);
    const url = canonicalURL(record.source, record.url);
    if (canonicalURL(record.source, archive.url) !== url) throw new Error("Gallery archive listing identity mismatch");
    const key = `${record.source}:${url}`;
    galleries.set(key, sanitizeGallery(record.source, url, [
      ...(galleries.get(key) || []), ...archiveGallery(record, archive)
    ]));
    archives++;
  }
  for (const [file, fingerprint] of fingerprints) {
    const after = await stat(file);
    if (`${after.ino}:${after.size}:${after.mtimeMs}` !== fingerprint) throw new Error("Gallery archives changed during read; rerun export");
  }
  console.log(`Read ${archives} local public-source detail archives; no images downloaded`);
  return galleries;
}
