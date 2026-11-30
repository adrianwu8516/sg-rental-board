export const SOURCES = ["PropertyGuru", "Roomies", "SOLO"];
export const GROUPS = {
  priority: "優先待核",
  pending: "條件待核",
  unread: "未詳讀",
  excluded: "已排除／失效"
};
export const ROOMS = {
  master: "主人房",
  common: "普通房",
  studio: "Studio",
  whole: "整套",
  shared: "共用臥室",
  private: "獨立臥室",
  unknown: "房型待核"
};
export const AREAS = [
  "Ang Mo Kio", "Bedok", "Bishan", "Boon Lay", "Bukit Batok", "Bukit Merah",
  "Bukit Panjang", "Bukit Timah", "Bugis", "Changi", "Chinatown", "Choa Chu Kang",
  "Clementi", "Dover", "Geylang", "Hougang", "Jurong East", "Jurong West",
  "Kallang", "Lavender", "Marine Parade", "Novena", "Orchard", "Outram",
  "Pasir Ris", "Paya Lebar", "Pioneer", "Potong Pasir", "Punggol", "Queenstown",
  "Redhill", "Sembawang", "Sengkang", "Serangoon", "Simei", "Tampines",
  "Tanah Merah", "Tanjong Pagar", "Telok Blangah", "Toa Payoh", "Tuas",
  "Whampoa", "Woodlands", "Yishun"
];
const HOSTS = {
  PropertyGuru: "www.propertyguru.com.sg",
  Roomies: "www.roomies.sg",
  SOLO: "solo.sg"
};
const PATHS = {
  PropertyGuru: /^\/listing\/[a-z0-9-]+-\d{5,12}$/,
  Roomies: /^\/rooms\/\d{1,12}$/,
  SOLO: /^\/listing\/[a-z0-9-]+-[a-f0-9]{8}$/
};

export function canonicalURL(source, value) {
  if (!SOURCES.includes(source) || typeof value !== "string") return null;
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" || url.hostname !== HOSTS[source] ||
        url.username || url.password || url.port || !PATHS[source].test(url.pathname)) return null;
    return `https://${HOSTS[source]}${url.pathname}`;
  } catch {
    return null;
  }
}

export function selectListings(listings, filters = {}) {
  const query = (filters.query || "").trim().toLowerCase();
  const result = listings.filter((item) =>
    (!filters.group || item.group === filters.group) &&
    (!filters.source || item.source === filters.source) &&
    (filters.photos !== "with" || item.photos.length > 0) &&
    (filters.photos !== "without" || item.photos.length === 0) &&
    (!filters.room || item.roomType === filters.room) &&
    (!query || `${item.id} ${item.source} ${item.area || ""} ${ROOMS[item.roomType]}`.toLowerCase().includes(query)) &&
    (filters.price !== "known" || item.rentSGD !== null) &&
    (filters.price !== "unknown" || item.rentSGD === null) &&
    (!filters.maxRent || (item.rentSGD === null
      ? filters.includeUnknown !== false
      : item.rentSGD <= Number(filters.maxRent)))
  );
  const sourceOrder = (a, b) => SOURCES.indexOf(a.source) - SOURCES.indexOf(b.source);
  const groupOrder = (a, b) => Object.keys(GROUPS).indexOf(a.group) - Object.keys(GROUPS).indexOf(b.group);
  const price = (item) => item.rentSGD ?? Infinity;
  const newer = (a, b) => (b.sourceUpdatedAt || "").localeCompare(a.sourceUpdatedAt || "");
  const by = {
    photos: (a, b) => Number(b.photos.length > 0) - Number(a.photos.length > 0) || groupOrder(a, b) || sourceOrder(a, b),
    source: (a, b) => sourceOrder(a, b) || groupOrder(a, b),
    priority: (a, b) => groupOrder(a, b) || sourceOrder(a, b),
    rent: (a, b) => price(a) - price(b) || sourceOrder(a, b),
    updated: (a, b) => newer(a, b) || sourceOrder(a, b)
  }[filters.sort] || sourceOrder;
  return result.sort((a, b) => by(a, b) || a.id.localeCompare(b.id, "en", { numeric: true }));
}
