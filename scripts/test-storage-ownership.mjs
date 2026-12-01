/**
 * Test Suite: lib/storageOwnership.js
 *
 * Verifies:
 * 1. Customer deleting their own photo/banner/gallery image: allowed.
 * 2. Customer attempting to delete another customer's object: rejected.
 * 3. Path traversal attempts (../, %2e%2e, encoded): rejected.
 * 4. Malformed, empty, non-bucket, and non-HTTPS URLs: rejected.
 * 5. Admin-prefixed avatars/ and legacy slug paths in photo: rejected (not an owner prefix).
 * 6. Gallery image ownership requires both customer_id AND item_id.
 * 7. Banner cid- fallback prefix also enforced correctly.
 *
 * Run: node scripts/test-storage-ownership.mjs
 */

import path from "node:path";
import { register } from "node:module";
import { pathToFileURL } from "node:url";

const projectRoot = process.cwd();
const loaderSource = `
  import path from "node:path";
  import fs from "node:fs";
  import { pathToFileURL } from "node:url";

  const root = ${JSON.stringify(projectRoot)};

  export async function resolve(specifier, context, nextResolve) {
    if (specifier.startsWith("@/")) {
      const target = path.join(root, specifier.slice(2));
      const resolved = fs.existsSync(target) ? target : target + ".js";
      return { url: pathToFileURL(resolved).href, shortCircuit: true };
    }
    if ((specifier.startsWith("./") || specifier.startsWith("../")) && !path.extname(specifier)) {
      const parentDir = path.dirname(new URL(context.parentURL).pathname.replace(/^\\/([A-Za-z]:)/, "$1"));
      const candidate = path.resolve(parentDir, specifier + ".js");
      if (fs.existsSync(candidate)) {
        return { url: pathToFileURL(candidate).href, shortCircuit: true };
      }
    }
    return nextResolve(specifier, context);
  }
`;
register(
  `data:text/javascript;base64,${Buffer.from(loaderSource).toString("base64")}`,
  pathToFileURL(path.join(projectRoot, "package.json"))
);

process.env.NEXT_PUBLIC_SUPABASE_URL = "https://xajdjydcurfaznqpidla.supabase.co";

const { extractOwnedStoragePath, getOwnedPhotoPath, getOwnedBannerPath, getOwnedGalleryImagePath } =
  await import("../lib/storageOwnership.js");

const BASE = "https://xajdjydcurfaznqpidla.supabase.co";
const AUTH_ID   = "auth-user-aaa-111";
const OTHER_ID  = "auth-user-bbb-222";
const CUST_ID   = "cust-id-123";
const ITEM_ID   = "item-id-456";
const OTHER_ITEM = "item-id-999";

let passed = 0;
let failed = 0;

function ok(msg)  { console.log(`  PASS: ${msg}`); passed++; }
function err(msg) { console.error(`  FAIL: ${msg}`); failed++; }

function expect(label, got, expected) {
  if (got === expected) {
    ok(`${label} → ${JSON.stringify(got)}`);
  } else {
    err(`${label}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(got)}`);
  }
}

function expectNonNull(label, got) {
  if (got !== null) {
    ok(`${label} → "${got}"`);
  } else {
    err(`${label}: expected a non-null path, got null`);
  }
}

function expectNull(label, got) {
  if (got === null) {
    ok(`${label} → null (rejected)`);
  } else {
    err(`${label}: expected null (rejection), got "${got}"`);
  }
}

console.log("=== NFCISTA STORAGE OWNERSHIP TESTS ===\n");

// ── 1. getOwnedPhotoPath ────────────────────────────────────────────────────
console.log("1. Profile photo ownership (customers/{auth_user_id}/{filename})...");

expectNonNull("Own photo — valid",
  getOwnedPhotoPath(`${BASE}/storage/v1/object/public/profile-photos/customers/${AUTH_ID}/1234567890.jpg`, AUTH_ID));

expectNull("Other customer's photo — rejected",
  getOwnedPhotoPath(`${BASE}/storage/v1/object/public/profile-photos/customers/${OTHER_ID}/1234567890.jpg`, AUTH_ID));

expectNull("Admin avatars/ path — rejected (not under customers/)",
  getOwnedPhotoPath(`${BASE}/storage/v1/object/public/profile-photos/avatars/my-slug-1234567890.jpg`, AUTH_ID));

expectNull("Wrong bucket — rejected",
  getOwnedPhotoPath(`${BASE}/storage/v1/object/public/gallery-images/customers/${AUTH_ID}/1234567890.jpg`, AUTH_ID));

expectNull("Path traversal: ../other — rejected",
  getOwnedPhotoPath(`${BASE}/storage/v1/object/public/profile-photos/customers/${AUTH_ID}/../${OTHER_ID}/evil.jpg`, AUTH_ID));

expectNull("Encoded traversal: %2e%2e — rejected",
  getOwnedPhotoPath(`${BASE}/storage/v1/object/public/profile-photos/customers/${AUTH_ID}/%2e%2e/${OTHER_ID}/evil.jpg`, AUTH_ID));

expectNull("Double-encoded traversal: %252e%252e — rejected",
  getOwnedPhotoPath(`${BASE}/storage/v1/object/public/profile-photos/customers/%252e%252e/${AUTH_ID}/evil.jpg`, AUTH_ID));

expectNull("Null/empty URL — rejected",
  getOwnedPhotoPath("", AUTH_ID));

expectNull("Non-HTTPS URL — rejected",
  getOwnedPhotoPath(`${BASE.replace("https://", "http://")}/storage/v1/object/public/profile-photos/customers/${AUTH_ID}/1234567890.jpg`, AUTH_ID));

expectNull("Wrong origin — rejected",
  getOwnedPhotoPath(`https://evil.example.com/storage/v1/object/public/profile-photos/customers/${AUTH_ID}/1234567890.jpg`, AUTH_ID));

expectNull("javascript: scheme — rejected",
  getOwnedPhotoPath("javascript:alert(1)", AUTH_ID));

expectNull("No auth_user_id supplied — rejected",
  getOwnedPhotoPath(`${BASE}/storage/v1/object/public/profile-photos/customers/${AUTH_ID}/1234567890.jpg`, null));

expectNull("Two levels of filename (depth 2) — rejected",
  getOwnedPhotoPath(`${BASE}/storage/v1/object/public/profile-photos/customers/${AUTH_ID}/subdir/1234567890.jpg`, AUTH_ID));

// ── 2. getOwnedBannerPath ───────────────────────────────────────────────────
console.log("\n2. Profile banner ownership (customers/{auth_user_id}/banners/{filename})...");

expectNonNull("Own banner — auth_user_id prefix",
  getOwnedBannerPath(`${BASE}/storage/v1/object/public/profile-photos/customers/${AUTH_ID}/banners/1234567890.jpg`, AUTH_ID, CUST_ID));

expectNonNull("Own banner — cid- fallback prefix",
  getOwnedBannerPath(`${BASE}/storage/v1/object/public/profile-photos/customers/cid-${CUST_ID}/banners/1234567890.jpg`, null, CUST_ID));

expectNull("Other customer's banner — auth_user_id mismatch",
  getOwnedBannerPath(`${BASE}/storage/v1/object/public/profile-photos/customers/${OTHER_ID}/banners/1234567890.jpg`, AUTH_ID, CUST_ID));

expectNull("Photo path instead of banner subpath — rejected",
  getOwnedBannerPath(`${BASE}/storage/v1/object/public/profile-photos/customers/${AUTH_ID}/1234567890.jpg`, AUTH_ID, CUST_ID));

expectNull("Path traversal in banner — rejected",
  getOwnedBannerPath(`${BASE}/storage/v1/object/public/profile-photos/customers/${AUTH_ID}/banners/../../../evil.jpg`, AUTH_ID, CUST_ID));

expectNull("No auth_user_id and no customer_id — rejected",
  getOwnedBannerPath(`${BASE}/storage/v1/object/public/profile-photos/customers/${AUTH_ID}/banners/1234567890.jpg`, null, null));

// ── 3. getOwnedGalleryImagePath ─────────────────────────────────────────────
console.log("\n3. Gallery image ownership (gallery/{customer_id}/{item_id}/{filename})...");

expectNonNull("Own gallery image — valid",
  getOwnedGalleryImagePath(`${BASE}/storage/v1/object/public/gallery-images/gallery/${CUST_ID}/${ITEM_ID}/1234567890.jpg`, CUST_ID, ITEM_ID));

expectNull("Other customer's gallery image — rejected",
  getOwnedGalleryImagePath(`${BASE}/storage/v1/object/public/gallery-images/gallery/${CUST_ID}/${ITEM_ID}/1234567890.jpg`, OTHER_ID, ITEM_ID));

expectNull("Other item_id — rejected",
  getOwnedGalleryImagePath(`${BASE}/storage/v1/object/public/gallery-images/gallery/${CUST_ID}/${OTHER_ITEM}/1234567890.jpg`, CUST_ID, ITEM_ID));

expectNull("Wrong bucket (profile-photos instead of gallery-images) — rejected",
  getOwnedGalleryImagePath(`${BASE}/storage/v1/object/public/profile-photos/gallery/${CUST_ID}/${ITEM_ID}/1234567890.jpg`, CUST_ID, ITEM_ID));

expectNull("Path traversal: ../../other-customer — rejected",
  getOwnedGalleryImagePath(`${BASE}/storage/v1/object/public/gallery-images/gallery/${CUST_ID}/${ITEM_ID}/../../evil.jpg`, CUST_ID, ITEM_ID));

expectNull("Null customer_id — rejected",
  getOwnedGalleryImagePath(`${BASE}/storage/v1/object/public/gallery-images/gallery/${CUST_ID}/${ITEM_ID}/1234567890.jpg`, null, ITEM_ID));

expectNull("Null item_id — rejected",
  getOwnedGalleryImagePath(`${BASE}/storage/v1/object/public/gallery-images/gallery/${CUST_ID}/${ITEM_ID}/1234567890.jpg`, CUST_ID, null));

expectNull("Missing filename segment (depth 0 remaining) — rejected",
  getOwnedGalleryImagePath(`${BASE}/storage/v1/object/public/gallery-images/gallery/${CUST_ID}/${ITEM_ID}/`, CUST_ID, ITEM_ID));

expectNull("Extra subdir in gallery (depth 2 remaining) — rejected",
  getOwnedGalleryImagePath(`${BASE}/storage/v1/object/public/gallery-images/gallery/${CUST_ID}/${ITEM_ID}/subdir/1234567890.jpg`, CUST_ID, ITEM_ID));

// ── 4. extractOwnedStoragePath edge cases ───────────────────────────────────
console.log("\n4. extractOwnedStoragePath edge cases...");

expectNull("Null url — rejected",
  extractOwnedStoragePath({ url: null, bucket: "profile-photos", allowedRules: [{ prefix: "customers/x/", exactRemainingSegments: 1 }] }));

expectNull("Empty allowedRules — rejected",
  extractOwnedStoragePath({ url: `${BASE}/storage/v1/object/public/profile-photos/customers/x/file.jpg`, bucket: "profile-photos", allowedRules: [] }));

expectNull("Backslash in path — rejected",
  extractOwnedStoragePath({ url: `${BASE}/storage/v1/object/public/profile-photos/customers/x\\..\\y/file.jpg`, bucket: "profile-photos", allowedRules: [{ prefix: "customers/x/", exactRemainingSegments: 1 }] }));

expectNull("Null byte in path — rejected",
  extractOwnedStoragePath({ url: `${BASE}/storage/v1/object/public/profile-photos/customers/x/\0evil.jpg`, bucket: "profile-photos", allowedRules: [{ prefix: "customers/x/", exactRemainingSegments: 1 }] }));

expectNull("Explicit null expectedOrigin — rejected (fail-closed)",
  extractOwnedStoragePath({ url: `${BASE}/storage/v1/object/public/profile-photos/customers/x/file.jpg`, bucket: "profile-photos", allowedRules: [{ prefix: "customers/x/", exactRemainingSegments: 1 }], expectedOrigin: null }));

// Missing or invalid NEXT_PUBLIC_SUPABASE_URL must fail closed
{
  const prevUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  try {
    delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    expectNull("Missing NEXT_PUBLIC_SUPABASE_URL — rejected (fail-closed)",
      getOwnedPhotoPath(`${BASE}/storage/v1/object/public/profile-photos/customers/${AUTH_ID}/1234567890.jpg`, AUTH_ID));

    process.env.NEXT_PUBLIC_SUPABASE_URL = "not-a-valid-url";
    expectNull("Invalid NEXT_PUBLIC_SUPABASE_URL — rejected (fail-closed)",
      getOwnedPhotoPath(`${BASE}/storage/v1/object/public/profile-photos/customers/${AUTH_ID}/1234567890.jpg`, AUTH_ID));
  } finally {
    process.env.NEXT_PUBLIC_SUPABASE_URL = prevUrl;
  }
}

console.log(`\n=== SUMMARY: ${passed} passed, ${failed} failed ===`);
if (failed > 0) process.exit(1);
