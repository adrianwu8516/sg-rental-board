import test from "node:test";
import assert from "node:assert/strict";
import { archiveGallery } from "../scripts/gallery-input.mjs";
import { publicImageURL, sanitizeGallery } from "../image-policy.mjs";
import { buildPublic, sanitizeRecord, serializePublic } from "../scripts/export-public.mjs";
import { validatePublic } from "../public-schema.mjs";
import { selectListings } from "../dashboard-core.mjs";

const listing = "https://www.roomies.sg/rooms/321";
const first = "https://cloudinary.roomies.pics/image/upload/c_fill,dpr_1.0,f_jpg,fl_lossy,g_auto,h_512,q_auto:good,w_896/aaaaaaaaaaaaaaaaaaaa";
const scaled = "https://cloudinary.roomies.pics/image/upload/c_scale,dpr_1.0,f_jpg,fl_lossy,q_auto:good,w_672/aaaaaaaaaaaaaaaaaaaa";
const second = first.replace("aaaaaaaaaaaaaaaaaaaa", "bbbbbbbbbbbbbbbbbbbb");
const recommendation = first.replace("aaaaaaaaaaaaaaaaaaaa", "cccccccccccccccccccc");
const soloListing = "https://solo.sg/listing/example-deadbeef";
const soloImage = "https://solo.sg/media/deadbeef-1234-1234-1234-123456789abc/example-abcdef.jpeg";
const record = { source: "Roomies", url: listing };

test("legal-host image URLs normalize without cropping and variants deduplicate", () => {
  const canonical = "https://cloudinary.roomies.pics/image/upload/c_limit,w_1280,f_auto,q_auto/aaaaaaaaaaaaaaaaaaaa";
  assert.equal(publicImageURL("Roomies", listing, first), canonical);
  assert.equal(publicImageURL("Roomies", listing, scaled), canonical);
  assert.equal(publicImageURL("Roomies", listing, canonical), canonical);
  assert.deepEqual(sanitizeGallery("Roomies", listing, [first, scaled, first]), [canonical]);
  assert.equal(publicImageURL("SOLO", soloListing, soloImage), soloImage);
  assert.equal(publicImageURL("SOLO", soloListing,
    soloImage.replace("/media/", "/cdn-cgi/image/width=1280,quality=82,format=auto,fit=scale-down/media/")), soloImage);
});

test("image policy rejects Facebook, unsafe protocols/hosts, credentials, signed/private URLs and avatars", () => {
  for (const url of [
    "javascript:alert(1)", "data:image/svg+xml,<svg/>", "file:///tmp/image.jpg",
    first.replace("https:", "http:"), first.replace("cloudinary.roomies.pics", "cloudinary.roomies.pics.evil.test"),
    first.replace("https://", "https://user:pass@"), first.replace(".pics/", ".pics:444/"),
    first + "?token=private", first + "?signature=private", first + "?expires=999", first + "#private",
    first.replace("/c_fill,", "/s--private--/c_fill,"),
    "https://scontent.fbcdn.net/example.jpg", "https://www.facebook.com/photo.jpg",
    "https://www.roomies.sg/images/og-default.png",
    "https://cloudinary.roomies.pics/image/upload/avatar/person.jpg",
    "https://cloudinary.roomies.pics/image/upload/c_limit,w_1280,f_auto,q_auto/private/photo",
    "https://cloudinary.roomies.pics/image/upload/c_limit,w_1280,f_auto,q_auto/aaaa%2Faaaaaaaaaaaaaaaa",
    "https://solo.sg/__l5e/assets-v1/icons-Bed.webp"
  ]) assert.equal(publicImageURL("Roomies", listing, url), null, url);
  assert.equal(publicImageURL("Facebook", listing, first), null);
});

test("cross-source and cross-listing media cannot mix; PG remains permission-gated", () => {
  assert.equal(publicImageURL("Roomies", listing, soloImage), null);
  assert.equal(publicImageURL("SOLO", soloListing, first), null);
  assert.equal(publicImageURL("SOLO", soloListing, soloImage.replace("deadbeef-", "abcdefab-")), null);
  assert.equal(publicImageURL("PropertyGuru",
    "https://www.propertyguru.com.sg/listing/for-rent-example-12345678",
    "https://sg1-cdn.pgimgs.com/listing/12345678/UPHO.123.V800/example.jpg"), null);
  assert.deepEqual(archiveGallery(record, { url: "https://www.roomies.sg/rooms/999", images: [{ url: first }] }), []);
});

test("Roomies uses the exact structured listing's contiguous main gallery, never later recommendations", () => {
  const archive = {
    url: listing,
    structured: [{ "@type": "Organization", image: recommendation },
      { "@type": "RealEstateListing", url: listing, image: first, description: "PRIVATE_TEXT" }],
    images: [
      { url: first, alt: "PRIVATE_ADVERTISER room" },
      { url: second, alt: "PRIVATE_ADVERTISER room" },
      { url: scaled, alt: "PRIVATE_ADVERTISER room" },
      { url: "https://www.roomies.sg/images/flags/sg.svg", alt: "" },
      { url: recommendation, alt: "PRIVATE_ADVERTISER room" }
    ]
  };
  assert.deepEqual(archiveGallery(record, archive), sanitizeGallery("Roomies", listing, [first, second]));
  assert.equal(JSON.stringify(archiveGallery(record, archive)).includes("PRIVATE_"), false);
  archive.structured[1].url = "https://www.roomies.sg/rooms/999";
  assert.deepEqual(archiveGallery(record, archive), []);
});

test("SOLO structured gallery is tied to the archive URL and media UUID; source text never exported", () => {
  const photos = archiveGallery({ source: "SOLO", url: soloListing }, {
    url: soloListing,
    structured: [{ "@type": "RealEstateListing", image: [
      soloImage, soloImage, soloImage.replace("deadbeef-", "abcdefab-"), first
    ], name: "PRIVATE", description: "PRIVATE" }],
    images: [{ src: first, alt: "PRIVATE" }]
  });
  assert.deepEqual(photos, [soloImage]);
});

test("empty, malformed, missing gallery and logo-only archives stay honest", () => {
  for (const archive of [null, {}, { url: listing }, { url: listing, structured: ["invalid JSON"] },
    { url: listing, structured: [{ "@type": "RealEstateListing", url: listing, image: "https://www.roomies.sg/images/og-default.png" }] }
  ]) assert.deepEqual(archiveGallery(record, archive), []);
  const item = sanitizeRecord(record);
  assert.deepEqual(item.photos, []);
  assert.equal(item.photoStatus, "no_public_gallery");
});

test("public schema validates image arrays, rejects wrong-source injection, and retains non-image privacy projection", () => {
  const coverage = Object.fromEntries(["PropertyGuru", "Roomies", "SOLO"].map((source) => [source, {
    status: "incomplete", updatedAt: "2026-11-30T10:00:00Z"
  }]));
  const data = buildPublic({ records: [{ ...record, photos: [recommendation], contact: "PRIVATE" },
    { source: "Facebook", url: "https://www.facebook.com/private", photos: [first] }] },
  { rankedReviewedPotentialCandidates: [], explicitNonmatchSourceRecords: [] },
  coverage, "2026-11-30T10:00:00Z", new Map([[`Roomies:${listing}`, [first, scaled, second]]]));
  assert.equal(data.listings.length, 1);
  assert.equal(data.listings[0].photos.length, 2);
  assert.equal(data.listings[0].photoStatus, "public_unverified");
  assert.equal(serializePublic(data).includes("PRIVATE"), false);
  assert.equal(serializePublic(data).includes("cccccccccccccccccccc"), false);
  const dirty = structuredClone(data);
  dirty.listings[0].photos.push(soloImage);
  assert.throws(() => validatePublic(dirty));
  const duplicate = structuredClone(data);
  duplicate.listings[0].photos.push(duplicate.listings[0].photos[0]);
  assert.throws(() => validatePublic(duplicate));
});

test("photo-first sorting and photo filters preserve the complete no-image pool", () => {
  const withPhotos = sanitizeRecord(record, undefined, [first]);
  const without = sanitizeRecord({ source: "SOLO", url: soloListing });
  assert.equal(selectListings([without, withPhotos], { sort: "photos" })[0].id, withPhotos.id);
  assert.equal(selectListings([without, withPhotos], { photos: "with" }).length, 1);
  assert.equal(selectListings([without, withPhotos], { photos: "without" })[0].id, without.id);
  assert.equal(selectListings([without, withPhotos]).length, 2);
});
