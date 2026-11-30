import test from "node:test";
import assert from "node:assert/strict";
import { buildPublic, sanitizeRecord, serializePublic, condition } from "../scripts/export-public.mjs";
import { canonicalURL, selectListings } from "../dashboard-core.mjs";
import { parsePublicScript, validatePublic } from "../public-schema.mjs";

const url = "https://www.propertyguru.com.sg/listing/for-rent-example-12345678";
const record = (extra = {}) => ({ source: "PropertyGuru", id: "12345678", url,
  reviewStatus: "queued_detail", card: { price: { value: 1800 } }, ...extra });
const ranking = (items = [], excluded = []) => ({ rankedReviewedPotentialCandidates: items, explicitNonmatchSourceRecords: excluded });
const coverages = Object.fromEntries(["PropertyGuru", "Roomies", "SOLO"].map((source) =>
  [source, { status: "unrecognized_status", updatedAt: "2026-11-30T09:00:00Z" }]));
const build = (records, ranks = ranking()) => buildPublic({ records }, ranks, coverages, "2026-11-30T10:00:00Z");

test("full allowed pool is retained, Facebook and unrecognized sources never exported", () => {
  const records = [record(), record({ source: "Roomies", url: "https://www.roomies.sg/rooms/321" }),
    record({ source: "SOLO", url: "https://solo.sg/listing/example-deadbeef" }),
    { source: "Facebook", url: "https://www.facebook.com/groups/secret/posts/123", text: "PRIVATE" },
    { source: "facebook", fullReview: "PRIVATE" }, { source: "Unknown", url }];
  const data = build(records);
  assert.equal(data.listings.length, 3);
  assert.equal(data.coverage.reduce((sum, item) => sum + item.discovered, 0), 3);
  assert.equal(serializePublic(data).includes("PRIVATE"), false);
  validatePublic(data);
});

test("strict projection strips sensitive fields, free text, photos, and ranking reasons", () => {
  const secret = 'PRIVATE_MARKER +65 0000 0000 person@example.test <script>alert(1)</script>';
  const dirty = record({
    agent: secret, phone: secret, contact: secret, photos: [secret], fullReview: secret,
    sourceArchive: secret, place: secret, text: secret, notes: secret, viewing: secret,
    card: { title: secret, fullAddress: secret, text: secret, agent: secret, images: [secret], price: { value: 1800 } },
    review: { conditions: { cooking: secret, privateBathroom: secret }, notes: secret }
  });
  const data = build([dirty], ranking([{ ...dirty, rankingRationale: secret, fullReview: secret, reviewGroup: "missing_key_conditions" }]));
  const script = serializePublic(data);
  for (const forbidden of ["PRIVATE_MARKER", "0000", "@", "<script>", "photosReviewed", "fullReview", "sourceArchive", "rankingRationale"]) {
    assert.equal(script.includes(forbidden), false, forbidden);
  }
  assert.equal(data.listings[0].conditions.cooking, "unknown");
  assert.deepEqual(parsePublicScript(script), data);
  assert.throws(() => validatePublic({ ...data, phone: secret }));
});

test("canonical URLs require HTTPS, exact source host, no credentials/port, and listing paths", () => {
  assert.equal(canonicalURL("PropertyGuru", url + "?tracking=secret#contact"), url);
  for (const bad of [
    "http://www.propertyguru.com.sg/listing/for-rent-example-12345678",
    "https://www.propertyguru.com.sg.evil.test/listing/for-rent-example-12345678",
    "https://evil.test/?https://www.propertyguru.com.sg/listing/for-rent-example-12345678",
    "https://user:pass@www.propertyguru.com.sg/listing/for-rent-example-12345678",
    "https://www.propertyguru.com.sg:444/listing/for-rent-example-12345678",
    "javascript:alert(1)", "https://www.propertyguru.com.sg/contact",
    "https://www.propertyguru.com.sg/listing/%3Cscript%3E-12345678",
    "https://www.propertyguru.com.sg/listing/../contact",
    "https://www.facebook.com/groups/123", "https://www.roomies.sg/people/123"
  ]) assert.equal(canonicalURL("PropertyGuru", bad), null, bad);
  assert.equal(canonicalURL("SOLO", "https://solo.sg/listing/example-deadbeef"), "https://solo.sg/listing/example-deadbeef");
  assert.equal(canonicalURL("Roomies", "https://www.roomies.sg/rooms/321"), "https://www.roomies.sg/rooms/321");
  assert.throws(() => build([record({ url: "javascript:alert(1)" })]), /Invalid canonical/);
});

test("unknown is not false; only explicit boolean/controlled evidence establishes condition states", () => {
  assert.equal(condition("window", null), "unknown");
  assert.equal(condition("window", "None"), "unknown");
  assert.equal(condition("airConditioning", false), "no");
  assert.equal(condition("cooking", "No cooking"), "no");
  assert.equal(condition("cooking", "Kitchen advertised; cooking permission not explicit"), "unknown");
  assert.equal(condition("privateBathroom", "ensuite", { status: "allocation_or_facility_uncertain" }), "unknown");
  const item = sanitizeRecord(record({ review: { conditions: { ownerStaying: false, cooking: "Light cooking allowed", airConditioning: true } } }));
  assert.equal(item.conditions.ownerAbsent, "yes");
  assert.equal(item.conditions.cooking, "yes");
  assert.equal(item.conditions.window, "unknown");
  assert.equal(item.availability, "unconfirmed");
  assert.equal(item.allInMonthlySGD, null);
});

test("exclusions and platform unavailability are not recommendations; historical/unread records stay distinct", () => {
  assert.equal(sanitizeRecord(record()).group, "unread");
  assert.equal(sanitizeRecord(record({ kind: "historical_candidate_preserved" })).historical, true);
  assert.equal(sanitizeRecord(record({ reviewStatus: "detail_reviewed_conditions_pending" })).group, "pending");
  assert.equal(sanitizeRecord(record(), { reviewGroup: "closest_known_conditions" }).group, "priority");
  assert.equal(sanitizeRecord(record({ reviewStatus: "explicit_detail_rejection" }), { reviewGroup: "closest_known_conditions" }).group, "excluded");
  assert.equal(sanitizeRecord(record(), { reviewGroup: "explicit_nonmatch" }).group, "excluded");
  const unavailable = sanitizeRecord(record({ reviewStatus: "explicit_platform_unavailable" }));
  assert.equal(unavailable.group, "excluded");
  assert.equal(unavailable.availability, "unavailable_notice");
  const fullPool = build([record(), record({ kind: "historical_candidate_preserved" })]);
  assert.equal(fullPool.listings.length, 2);
  assert.equal(fullPool.coverage[0].uniqueSourceURLs, 1);
  assert.notEqual(fullPool.listings[0].id, fullPool.listings[1].id);
  const aliases = build([record({ reviewStatus: "explicit_detail_rejection" }),
    record({ kind: "historical_candidate_preserved", assessment: "discovery_only_not_shortlisted" })]);
  assert.equal(aliases.listings.length, 2);
  assert.equal(aliases.listings[1].group, "excluded");
  assert.equal(aliases.listings[1].historical, true);
  assert.equal(sanitizeRecord(record({ kind: "historical_candidate_preserved",
    assessment: "rejected_owner_stays" })).group, "excluded");
});

test("reviewed option price takes precedence over cheaper card; incomplete inclusive claims never become total", () => {
  const item = sanitizeRecord(record({ card: { price: { value: 999 } }, review: {
    advertisedBaseRentSGD: 1799, allInMonthlyRentSGD: 1799
  } }), { advertisedRentSGD: 1799, knownRecurringSubtotalSGD: 1829,
    allInMonthlySGD: 1799, financialAssessment: { subtotalIsCompleteTotal: false } });
  assert.equal(item.rentSGD, 1799);
  assert.equal(item.knownMonthlyMinimumSGD, 1829);
  assert.equal(item.allInMonthlySGD, null);
  const unknown = sanitizeRecord(record({ card: {} }));
  assert.equal(unknown.rentSGD, null);
  assert.equal(unknown.knownMonthlyMinimumSGD, null);
});

test("source update time is separate from observation; unsafe strings do not become dates", () => {
  const item = sanitizeRecord(record({ updatedAt: "2026-11-30T09:00:00Z",
    discoveredAt: "2026-11-30T08:00:00Z", card: { postedOn: { unix: 1795217499 } } }));
  assert.notEqual(item.sourceUpdatedAt, item.observedAt);
  const unknown = sanitizeRecord(record({ fetchedAt: "PRIVATE", updatedDate: "<img onerror=alert(1)>" }));
  assert.equal(unknown.sourceUpdatedAt, null);
  assert.equal(unknown.observedAt, null);
  const newer = build([record({ discoveredAt: "2026-11-30T09:30:00Z" })]);
  assert.equal(newer.coverage[0].searchStatus, "incomplete_or_unknown");
});

test("supplemental coverage uses latest source snapshot without exposing private fields or claiming completion", () => {
  const old = {
    status: "public_pagination_exhausted_text_archived_manual_reviews_pending",
    updatedAt: "2026-11-30T06:00:00Z"
  };
  const supplement = {
    status: "visible_categories_and_observed_recommendations_reviewed_other_scopes_incomplete",
    updatedAt: "2026-11-30T10:03:00Z",
    criteria: "PRIVATE_COVERAGE", queries: ["PRIVATE_COVERAGE"],
    listings: { private: { text: "PRIVATE_COVERAGE", phone: "PRIVATE_COVERAGE" } },
    reviewCounts: { newSourceRecords: 9999 }
  };
  const records = [record({ source: "Roomies", url: "https://www.roomies.sg/rooms/321",
    discoveredAt: "2026-11-30T10:02:00Z", reviewStatus: "explicit_card_rejection" })];
  for (const inputs of [[old, supplement], [supplement, old]]) {
    const data = buildPublic({ records }, ranking(), { ...coverages, Roomies: inputs }, "2026-11-30T10:06:00Z");
    const row = data.coverage.find((item) => item.source === "Roomies");
    assert.equal(row.sourceUpdatedAt, supplement.updatedAt);
    assert.equal(row.searchStatus, "incomplete_or_unknown");
    assert.equal(row.discovered, 1);
    assert.equal(row.excluded, 1);
    assert.equal(serializePublic(data).includes("PRIVATE_COVERAGE"), false);
    assert.equal(serializePublic(data).includes("9999"), false);
  }
  assert.throws(() => buildPublic({ records }, ranking(), { ...coverages, Roomies: [old, {}] }), /Missing coverage/);
});

test("XSS payloads are not rendered as executable data and serialized strings escape script boundaries", () => {
  const script = serializePublic({ value: "</script><img src=x onerror=alert(1)>&\u2028" });
  assert.equal(script.includes("<"), false);
  assert.equal(script.includes("\u2028"), false);
  const data = build([record()]);
  assert.throws(() => parsePublicScript(serializePublic(data) + "alert(1);"));
  const mutated = structuredClone(data);
  mutated.listings[0].area = '<img src=x onerror=alert(1)>';
  assert.throws(() => validatePublic(mutated));
});

test("filters preserve unknown prices by default, allow deliberate exclusion, and sort PG first", () => {
  const pg = sanitizeRecord(record());
  const roomies = sanitizeRecord(record({ source: "Roomies", url: "https://www.roomies.sg/rooms/321", card: {} }));
  const solo = sanitizeRecord(record({ source: "SOLO", url: "https://solo.sg/listing/example-deadbeef", card: {} }));
  const items = [roomies, solo, pg];
  assert.deepEqual(selectListings(items, { sort: "source" }).map((item) => item.source), ["PropertyGuru", "Roomies", "SOLO"]);
  assert.equal(selectListings(items, { maxRent: 1000 }).length, 2);
  assert.equal(selectListings(items, { maxRent: 1000, includeUnknown: false }).length, 0);
  assert.equal(selectListings(items, { price: "unknown" }).length, 2);
  assert.equal(selectListings(items, { source: "Roomies" }).length, 1);
  assert.equal(selectListings(items, { group: "priority" }).length, 0);
  assert.equal(selectListings(items, { query: "<script>" }).length, 0);
  assert.equal(selectListings(items, { query: "12345678" }).length, 1);
  assert.equal(selectListings(items, { room: "master" }).length, 0);
});
