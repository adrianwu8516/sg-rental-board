import { canonicalURL } from "./dashboard-core.mjs";

export const IMAGE_HOSTS = ["cloudinary.roomies.pics", "solo.sg"];

export function publicImageURL(source, listingURL, value) {
  const listing = canonicalURL(source, listingURL);
  if (!listing || typeof value !== "string" || /[\s\\]/.test(value)) return null;
  // PropertyGuru's terms prohibit posting its material on other websites.
  if (source === "PropertyGuru") return null;
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" || url.username || url.password || url.port || url.search || url.hash) return null;
    if (source === "Roomies" && url.hostname === "cloudinary.roomies.pics") {
      const match = url.pathname.match(/^\/image\/upload\/(?:[a-z0-9_,.:]+\/)?([a-z0-9]{20})$/);
      if (!match) return null;
      const transform = url.pathname.split("/").at(-2);
      if (transform !== "upload" && (!/^(?:c_(?:fill|scale|limit)|dpr_[\d.]+|f_(?:jpg|auto)|fl_lossy|g_auto|h_\d+|q_auto(?::good)?|w_\d+)(?:,(?:c_(?:fill|scale|limit)|dpr_[\d.]+|f_(?:jpg|auto)|fl_lossy|g_auto|h_\d+|q_auto(?::good)?|w_\d+))*$/.test(transform))) return null;
      return `https://cloudinary.roomies.pics/image/upload/c_limit,w_1280,f_auto,q_auto/${match[1]}`;
    }
    if (source === "SOLO" && url.hostname === "solo.sg") {
      const match = url.pathname.match(/^(?:\/cdn-cgi\/image\/width=\d+,quality=\d+,format=auto,fit=scale-down)?\/media\/([a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12})\/([a-z0-9-]+\.(?:jpe?g|png|webp))$/);
      if (!match || !listing.endsWith(`-${match[1].slice(0, 8)}`)) return null;
      return `https://solo.sg/media/${match[1]}/${match[2]}`;
    }
    return null;
  } catch {
    return null;
  }
}

export function sanitizeGallery(source, listingURL, values) {
  return [...new Set((Array.isArray(values) ? values : []).map((value) =>
    publicImageURL(source, listingURL, value)).filter(Boolean))];
}
