import { SOURCES, GROUPS, ROOMS, AREAS, canonicalURL } from "./dashboard-core.mjs";
import { publicImageURL } from "./image-policy.mjs";

const recordKeys = ["id", "source", "url", "group", "reviewStage", "historical", "roomType", "area",
  "rentSGD", "knownMonthlyMinimumSGD", "allInMonthlySGD", "conditions", "availability", "timing",
  "photos", "photoStatus", "sourceUpdatedAt", "observedAt"];
const conditionKeys = ["privateBathroom", "ownerAbsent", "cooking", "window", "airConditioning"];
const coverageKeys = ["source", "discovered", "uniqueSourceURLs", "priority", "pending", "unread", "excluded",
  "unavailableNotices", "historical", "sourceUpdatedAt", "searchStatus"];
const exactKeys = (object, keys) => object && typeof object === "object" && !Array.isArray(object) &&
  Object.keys(object).length === keys.length && keys.every((key) => Object.hasOwn(object, key));
const amount = (value) => value === null || (typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 1_000_000);
const timestamp = (value) => value === null || (typeof value === "string" &&
  /^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z)?$/.test(value) && Number.isFinite(Date.parse(value)));

export function validatePublic(data) {
  const fail = () => { throw new Error("公開資料格式或白名單驗證失敗，已停止載入。"); };
  if (!exactKeys(data, ["schemaVersion", "publicSourcesOnly", "generatedAt", "coverage", "listings"]) ||
      data.schemaVersion !== 2 || data.publicSourcesOnly !== true || !data.generatedAt || !timestamp(data.generatedAt) ||
      !Array.isArray(data.listings) || !Array.isArray(data.coverage) || data.coverage.length !== SOURCES.length) fail();
  const seen = new Set();
  for (const item of data.listings) {
    if (!exactKeys(item, recordKeys) || !SOURCES.includes(item.source) ||
        canonicalURL(item.source, item.url) !== item.url || typeof item.id !== "string" ||
        !/^(?:PG-\d{5,12}|RM-\d{1,12}|SO-[a-f0-9]{8})(?:-H)?$/.test(item.id) ||
        seen.has(item.id) || !Object.hasOwn(GROUPS, item.group) ||
        !["platform_notice", "card_only", "card_screened", "detail_reviewed"].includes(item.reviewStage) ||
        typeof item.historical !== "boolean" || !Object.hasOwn(ROOMS, item.roomType) ||
        !(item.area === null || AREAS.includes(item.area)) ||
        ![item.rentSGD, item.knownMonthlyMinimumSGD, item.allInMonthlySGD].every(amount) ||
        (item.rentSGD === null ? item.knownMonthlyMinimumSGD !== null : item.knownMonthlyMinimumSGD < item.rentSGD) ||
        !exactKeys(item.conditions, conditionKeys) ||
        !Object.values(item.conditions).every((value) => ["yes", "no", "unknown"].includes(value)) ||
        !["unavailable_notice", "unconfirmed"].includes(item.availability) ||
        !["advertised_now_or_soon", "other_timing", "conflicting", "unknown"].includes(item.timing) ||
        !Array.isArray(item.photos) || new Set(item.photos).size !== item.photos.length ||
        !item.photos.every((url) => publicImageURL(item.source, item.url, url) === url) ||
        item.photoStatus !== (item.source === "PropertyGuru" ? "permission_required"
          : item.photos.length ? "public_unverified" : "no_public_gallery") ||
        !timestamp(item.sourceUpdatedAt) || !timestamp(item.observedAt)) fail();
    seen.add(item.id);
  }
  for (const source of SOURCES) {
    const records = data.listings.filter((item) => item.source === source);
    const matches = data.coverage.filter((item) => item.source === source);
    if (matches.length !== 1) fail();
    const summary = matches[0];
    if (!exactKeys(summary, coverageKeys) || summary.discovered !== records.length ||
        summary.uniqueSourceURLs !== new Set(records.map((item) => item.url)).size ||
        !["priority", "pending", "unread", "excluded"].every((group) => summary[group] === records.filter((item) => item.group === group).length) ||
        summary.unavailableNotices !== records.filter((item) => item.availability === "unavailable_notice").length ||
        summary.historical !== records.filter((item) => item.historical).length ||
        !timestamp(summary.sourceUpdatedAt) ||
        !["partial_access_limited", "queried_pages_exhausted", "incomplete_or_unknown"].includes(summary.searchStatus)) fail();
  }
  return data;
}

export function parsePublicScript(script) {
  const prefix = "window.RENTALS = ";
  if (typeof script !== "string" || !script.startsWith(prefix) || !script.trimEnd().endsWith(";")) {
    throw new Error("公開資料檔案不是預期的 JSON 包裝格式。");
  }
  return validatePublic(JSON.parse(script.trimEnd().slice(prefix.length, -1)));
}
