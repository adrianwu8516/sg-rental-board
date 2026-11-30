import { readFile, writeFile, stat } from "node:fs/promises";
import { parseArgs } from "node:util";
import { pathToFileURL } from "node:url";
import { SOURCES, AREAS, canonicalURL } from "../dashboard-core.mjs";
import { validatePublic } from "../public-schema.mjs";
import { sanitizeGallery } from "../image-policy.mjs";
import { readGalleries } from "./gallery-input.mjs";

const money = (value) => typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 1_000_000 ? value : null;
const firstMoney = (...values) => values.map(money).find((value) => value !== null) ?? null;
const date = (value) => {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z)?$/.test(value)) return null;
  return Number.isNaN(Date.parse(value)) ? null : value;
};
const latestDate = (...values) => values.map(date).filter(Boolean).sort().at(-1) ?? null;
const text = (value) => typeof value === "string" ? value : "";
const normalized = (value) => text(value).trim().toLowerCase();
const yes = new Set(["advertised", "advertised; not tested", "true"]);
const negative = new Set(["no", "not allowed", "prohibited", "no cooking", "no air conditioning", "false"]);
const positive = {
  privateBathroom: new Set(["own bathroom", "ensuite", "private attached advertised", "attachedbath", "attached", "private bathroom", "privateensuite", "attachedprivatebath", "private", "attached bathroom", "ownbath", "en-suite bathroom", "private ensuite", "attached master", "eachpersonownprivatebath", "exclusive private bathroom not attached", "en-suite master", "private bathroom in both categories", "privateattached", "privateattachedbath", "exclusiveattachedbath", "1bed1bathmaster advertised", "en-suite self-contained unit", "attached bath", "private toilet notshared", "private toilet", "personalensuite", "personalwashroom", "ownbath notshared", "ownbath notshared withother tenants", "master private bathroom", "exclusivecommonbath", "masterattachedbath"]),
  cooking: new Set(["light cooking", "light cooking allowed", "cooking allowed", "light cooking advertised", "light cooking only", "all cooking structured field", "cooking allowed in sharedkitchen", "structured light cooking; text cooking allowed and clean after use", "cooking is allowed", "light boiling, nofrying", "light cooking title", "privatekitchenettewithcookingfacilities", "can do cooking", "cooking allowed advertised", "cooking available: yes", "cooking allowed norestrictions", "light cooking with heads-up", "fixed-time cooking available", "boiling/instantfoodonly", "kitchenuse except deepfrying", "no restrictions on cooking advertised; personal induction kitchenette"]),
  airConditioning: new Set(["air conditioning included in saved advertiser body", "no limit of using air-cond advertised", "wifi and aircon advertised", "air-conditioned in saved body", "newacs advertised"]),
  window: new Set(["window explicitly included", "large windows with lots of natural light", "panoramic ceiling-to-floor windows", "large window explicitly stated for both room categories"])
};

export function condition(key, value, assessment) {
  if (assessment && /unknown|uncertain/.test(text(assessment.status))) return "unknown";
  if (value === true) return "yes";
  if (value === false) return "no";
  const word = normalized(value);
  if (!word) return "unknown";
  if (negative.has(word)) return "no";
  if (key === "ownerStaying") return "unknown";
  if (positive[key]?.has(word) || (key === "airConditioning" && yes.has(word))) return "yes";
  if (assessment?.status === "advertised_not_verified" && key === "window") return "yes";
  return "unknown";
}

function cardRent(record) {
  if (record.source === "PropertyGuru") return money(record.card?.price?.value);
  if (money(record.advertisedCardRentSGD) !== null) return record.advertisedCardRentSGD;
  const value = record.source === "Roomies" ? record.card?.text : record.cardText;
  const match = text(value).match(/\$\s*([\d,]+(?:\.\d{1,2})?)\s*per month\b/i);
  return match ? money(Number(match[1].replaceAll(",", ""))) : null;
}

function roomType(record, ranked) {
  if (ranked?.roomTypeAssessment?.privacyStatus === "advertised_shared_sleeping") return "shared";
  if (/conflicting/.test(text(ranked?.roomTypeAssessment?.privacyStatus))) return "unknown";
  // Only short structured headers/card fields are classified; no source text is exported.
  const value = [
    ranked?.roomTypeAssessment?.advertised, record.roomType,
    record.source === "SOLO" ? text(record.cardText).split("Updated")[0] : null,
    record.source === "Roomies" ? record.card?.text : null,
    record.source === "PropertyGuru" ? record.card?.typeText : null
  ].filter(Boolean).join(" ").toLowerCase();
  if (/\bshared room\b/.test(value)) return "shared";
  if (/\bmaster\b/.test(value)) return "master";
  if (/\bstudio\b|self-contained/.test(value)) return "studio";
  if (/\bcommon\b/.test(value)) return "common";
  if (/whole (unit|apartment)|entire (unit|apartment)/.test(value)) return "whole";
  if (ranked?.roomTypeAssessment?.privacyStatus === "advertised_private_sleeping" || /private room|furnished room/.test(value)) return "private";
  return "unknown";
}

function area(record) {
  const value = record.source === "PropertyGuru"
    ? text(record.card?.fullAddress)
    : record.source === "Roomies" ? text(record.card?.text) : text(record.cardText).split("Contact")[0];
  return AREAS.find((name) => new RegExp(`\\b${name.replaceAll(" ", "\\s+")}\\b`, "i").test(value)) ?? null;
}

function groupFor(record, ranked) {
  if (text(record.reviewStatus).startsWith("explicit_") ||
      text(record.assessment).startsWith("rejected") ||
      record.review?.status === "excluded" || ranked?.reviewGroup === "explicit_nonmatch" ||
      record.offlineAssessment?.explicitExclusion === true) return "excluded";
  if (ranked?.reviewGroup === "closest_known_conditions") return "priority";
  if (ranked || /reviewed|review_reused/.test(text(record.reviewStatus)) ||
      ["complete_public_listing_text_and_structured_fields", "live_detail_specific_terms_and_site_fields"].includes(record.reviewLevel)) return "pending";
  return "unread";
}

export function sanitizeRecord(record, ranked, imageURLs = []) {
  if (!SOURCES.includes(record.source)) return null;
  const url = canonicalURL(record.source, record.url);
  if (!url) throw new Error(`Invalid canonical listing URL for ${record.source}; export stopped`);
  const review = record.review || {};
  const group = groupFor(record, ranked);
  const conditions = ranked?.conditions || review.conditions || record.conditions || {};
  const assessments = ranked?.conditionAssessment || {};
  const rentSGD = firstMoney(ranked?.advertisedRentSGD, review.advertisedRentSGD,
    review.advertisedBaseRentSGD, review.rentSGD, record.rentSGD, cardRent(record));
  const subtotal = firstMoney(ranked?.knownRecurringSubtotalSGD, ranked?.financialAssessment?.knownRecurringSubtotalSGD);
  const owner = condition("ownerStaying", conditions.ownerStaying, assessments.ownerStaying);
  const knownMonthlyMinimumSGD = rentSGD === null ? null : Math.max(rentSGD, subtotal ?? rentSGD);
  const postedUnix = record.source === "PropertyGuru" ? record.card?.postedOn?.unix : null;
  const sourceUpdatedAt = typeof postedUnix === "number" && postedUnix > 0 && postedUnix < 4_102_444_800
    ? new Date(postedUnix * 1000).toISOString()
    : record.source === "SOLO" ? date(record.updatedDate) || date(record.publishedAt) : null;
  const unavailable = record.reviewStatus === "explicit_platform_unavailable";
  const photos = sanitizeGallery(record.source, url, imageURLs);
  return {
    id: `${{ PropertyGuru: "PG", Roomies: "RM", SOLO: "SO" }[record.source]}-${url.split("-").at(-1).split("/").at(-1)}${record.kind === "historical_candidate_preserved" ? "-H" : ""}`,
    source: record.source,
    url,
    group,
    reviewStage: unavailable ? "platform_notice" : group === "unread" ? "card_only"
      : record.reviewStatus === "explicit_card_rejection" || record.reviewLevel === "search_card_only" ? "card_screened" : "detail_reviewed",
    historical: record.historicalEvidenceOnly === true || record.kind === "historical_candidate_preserved",
    roomType: roomType(record, ranked),
    area: area(record),
    rentSGD,
    knownMonthlyMinimumSGD,
    // Unknown/capped fees and advertiser inclusive claims never establish a complete total.
    allInMonthlySGD: ranked?.financialAssessment?.subtotalIsCompleteTotal === true
      ? money(ranked.financialAssessment.allInMonthlySGD) : null,
    conditions: {
      privateBathroom: condition("privateBathroom", conditions.privateBathroom, assessments.privateBathroom),
      ownerAbsent: owner === "yes" ? "no" : owner === "no" ? "yes" : "unknown",
      cooking: condition("cooking", conditions.cooking, assessments.cooking),
      window: condition("window", conditions.window, assessments.window),
      airConditioning: condition("airConditioning", conditions.airConditioning, assessments.airConditioning)
    },
    availability: unavailable ? "unavailable_notice" : "unconfirmed",
    timing: ({
      advertised_early_december_or_now_not_verified: "advertised_now_or_soon",
      timing_exception_reserve: "other_timing",
      conflicting_or_invalid_date_needs_confirmation: "conflicting"
    })[ranked?.availabilityAssessment?.fit] || "unknown",
    photos,
    photoStatus: record.source === "PropertyGuru" ? "permission_required"
      : photos.length ? "public_unverified" : "no_public_gallery",
    sourceUpdatedAt,
    observedAt: latestDate(record.fetchedAt, review.sourceFetchedAt, ranked?.sourceFetchedAt,
      record.detailReadAt, record.discoveredAt)
  };
}

export function buildPublic(pool, ranking, coverageInputs = {}, generatedAt = new Date().toISOString(), galleries = new Map()) {
  if (!Array.isArray(pool?.records) || !Array.isArray(ranking?.rankedReviewedPotentialCandidates) ||
      !Array.isArray(ranking?.explicitNonmatchSourceRecords)) throw new Error("Unsupported input schema");
  const ranked = new Map();
  for (const item of [...ranking.rankedReviewedPotentialCandidates, ...ranking.explicitNonmatchSourceRecords]) {
    if (!SOURCES.includes(item.source)) continue;
    const url = canonicalURL(item.source, item.url);
    if (!url) throw new Error("Invalid allowed-source ranking URL");
    const key = `${item.source}:${url}`;
    if (ranked.has(key)) throw new Error("Duplicate allowed-source ranking record");
    ranked.set(key, item);
  }
  const projected = pool.records.filter((item) => SOURCES.includes(item.source)).map((item) =>
    sanitizeRecord(item, ranked.get(`${item.source}:${canonicalURL(item.source, item.url)}`),
      galleries.get(`${item.source}:${canonicalURL(item.source, item.url)}`))
  );
  const currentByURL = new Map(projected.filter((item) => !item.historical).map((item) => [item.url, item]));
  const listings = projected.map((item) => {
    const current = item.historical ? currentByURL.get(item.url) : null;
    return current ? { ...current, id: item.id, historical: true } : item;
  });
  if (new Set(listings.map((item) => item.id)).size !== listings.length) throw new Error("Duplicate public source record");
  const coverage = SOURCES.map((source) => {
    const items = listings.filter((item) => item.source === source);
    const inputs = [coverageInputs[source]].flat();
    if (!inputs.length || inputs.some((input) => !input || typeof input.status !== "string")) {
      throw new Error(`Missing coverage for ${source}`);
    }
    const input = inputs.toSorted((a, b) => (date(a.updatedAt) || "").localeCompare(date(b.updatedAt) || "")).at(-1);
    const count = (group) => items.filter((item) => item.group === group).length;
    return {
      source,
      discovered: items.length,
      uniqueSourceURLs: new Set(items.map((item) => item.url)).size,
      priority: count("priority"),
      pending: count("pending"),
      unread: count("unread"),
      excluded: count("excluded"),
      unavailableNotices: items.filter((item) => item.availability === "unavailable_notice").length,
      historical: items.filter((item) => item.historical).length,
      sourceUpdatedAt: date(input.updatedAt),
      searchStatus: items.some((item) => item.observedAt && (!date(input.updatedAt) || item.observedAt > input.updatedAt))
        ? "incomplete_or_unknown" : ({
        partial_access_blocked_with_unread_detail_queue: "partial_access_limited",
        public_pagination_exhausted_text_archived_manual_reviews_pending: "queried_pages_exhausted",
        public_pagination_exhausted_screening_reviewed_photos_and_unknowns_pending: "queried_pages_exhausted"
      })[input.status] || "incomplete_or_unknown"
    };
  });
  return validatePublic({ schemaVersion: 2, publicSourcesOnly: true, generatedAt: date(generatedAt), coverage, listings });
}

export function serializePublic(data) {
  return `window.RENTALS = ${JSON.stringify(data, null, 2).replaceAll("<", "\\u003c").replaceAll(">", "\\u003e").replaceAll("&", "\\u0026").replaceAll("\u2028", "\\u2028").replaceAll("\u2029", "\\u2029")};\n`;
}

async function main() {
  const { values } = parseArgs({ options: {
    pool: { type: "string" }, ranking: { type: "string" },
    "propertyguru-coverage": { type: "string" }, "roomies-coverage": { type: "string" },
    "roomies-supplement-coverage": { type: "string" },
    "archive-dir": { type: "string" },
    "solo-coverage": { type: "string" }, out: { type: "string", default: "data.js" }
  } });
  for (const key of ["pool", "ranking", "propertyguru-coverage", "roomies-coverage", "solo-coverage", "archive-dir"]) {
    if (!values[key]) throw new Error(`Missing --${key}`);
  }
  const keys = ["pool", "ranking", "propertyguru-coverage", "roomies-coverage", "solo-coverage"];
  if (values["roomies-supplement-coverage"]) keys.push("roomies-supplement-coverage");
  const fingerprint = async () => Promise.all(keys.map(async (key) => {
    const info = await stat(values[key]);
    return `${info.ino}:${info.size}:${info.mtimeMs}`;
  }));
  const before = await fingerprint();
  const read = async (path) => JSON.parse(await readFile(path, "utf8"));
  const [pool, ranking, pg, roomies, solo, roomiesSupplement] = await Promise.all(
    keys.map((key) => read(values[key]))
  );
  const galleries = await readGalleries(pool, values["archive-dir"]);
  if (JSON.stringify(before) !== JSON.stringify(await fingerprint())) throw new Error("Inputs changed during read; rerun export");
  const data = buildPublic(pool, ranking, {
    PropertyGuru: pg, Roomies: values["roomies-supplement-coverage"] ? [roomies, roomiesSupplement] : roomies, SOLO: solo
  }, new Date().toISOString(), galleries);
  await writeFile(values.out, serializePublic(data));
  console.log(JSON.stringify({ generatedAt: data.generatedAt, records: data.listings.length, coverage: data.coverage }, null, 2));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => { console.error(error.message); process.exitCode = 1; });
}
