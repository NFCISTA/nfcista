/**
 * Test Suite: Client-Side Image Compression & Upload Integration
 *
 * Covers:
 * 1. Small images are not unnecessarily compressed.
 * 2. Large JPEG images are compressed and resized.
 * 3. PNG transparency is preserved (WebP or PNG fallback, never JPEG).
 * 4. Aspect ratio is preserved across portrait, landscape, and banner dimensions.
 * 5. Unsupported formats and corrupt files are handled gracefully.
 * 6. Original files > 20 MB are rejected (exact 20 MB accepted).
 * 7. Optimized files >= 5 MB are rejected cleanly and resources released.
 * 8. Photo upload & replacement UI/API integration preserved.
 * 9. Banner upload & replacement UI/API integration preserved.
 * 10. Existing delete operations & server security checks preserved intact.
 *
 * Run: node scripts/test-image-compression.mjs
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  ALLOWED_IMAGE_MIME_TYPES,
  MAX_ORIGINAL_IMAGE_BYTES,
  MAX_OPTIMIZED_IMAGE_BYTES,
  IMAGE_COMPRESSION_PRESETS,
  validateOriginalImageFile,
  validateOptimizedImageFile,
  computeScaledDimensions,
  hasImageTransparency,
  compressImageFile,
  optimizeProfilePhoto,
  optimizeBannerImage,
} from "../lib/imageCompression.js";

let passed = 0;
let failed = 0;

function check(label, fn) {
  try {
    fn();
    console.log(`  PASS: ${label}`);
    passed++;
  } catch (err) {
    console.error(`  FAIL: ${label} -> ${err.message}`);
    failed++;
  }
}

async function checkAsync(label, fn) {
  try {
    await fn();
    console.log(`  PASS: ${label}`);
    passed++;
  } catch (err) {
    console.error(`  FAIL: ${label} -> ${err.message}`);
    failed++;
  }
}

function makeFakeFile(name, type, sizeBytes) {
  const bytes = new Uint8Array(Math.min(sizeBytes, 64));
  const f = new File([bytes], name, { type });
  if (sizeBytes !== f.size) {
    Object.defineProperty(f, "size", { value: sizeBytes, configurable: true });
  }
  return f;
}

function createMockCodec({
  width,
  height,
  transparent = false,
  webpSupported = true,
  throwOnDecode = false,
  sizeCalculator,
}) {
  let decodeReleased = 0;
  let surfaceReleased = 0;
  const encodeCalls = [];

  return {
    getStats: () => ({ decodeReleased, surfaceReleased, encodeCalls }),
    codec: {
      async decode() {
        if (throwOnDecode) {
          throw new Error("Simulated corrupt image header");
        }
        return {
          width,
          height,
          release: () => {
            decodeReleased++;
          },
        };
      },
      renderAndMeasure(_decoded, targetWidth, targetHeight) {
        return {
          transparent,
          async toBlob(mimeType, quality) {
            encodeCalls.push({ mimeType, quality, targetWidth, targetHeight });
            const effectiveMime =
              mimeType === "image/webp" && !webpSupported ? "image/png" : mimeType;
            const size = sizeCalculator({
              mimeType: effectiveMime,
              quality,
              targetWidth,
              targetHeight,
            });
            const blob = new Blob([new Uint8Array(16)], { type: effectiveMime });
            Object.defineProperty(blob, "size", { value: size, configurable: true });
            return blob;
          },
          release: () => {
            surfaceReleased++;
          },
        };
      },
    },
  };
}

console.log("=== NFCISTA CLIENT-SIDE IMAGE COMPRESSION TESTS ===\n");

// 1. Small images are not unnecessarily compressed
console.log("1. Small image fast-path...");
await checkAsync("Small photo (180 KB, 800x800) skips re-compression and returns original File", async () => {
  const file = makeFakeFile("headshot.jpg", "image/jpeg", 180 * 1024);
  const mock = createMockCodec({
    width: 800,
    height: 800,
    sizeCalculator: () => 250 * 1024,
  });
  const res = await optimizeProfilePhoto(file, { codec: mock.codec });
  assert.equal(res.success, true);
  assert.equal(res.skipped, true);
  assert.equal(res.file, file);
  assert.equal(mock.getStats().encodeCalls.length, 0);
  assert.equal(mock.getStats().decodeReleased, 1);
});

await checkAsync("Small banner (400 KB, 1200x500) skips re-compression", async () => {
  const file = makeFakeFile("banner.webp", "image/webp", 400 * 1024);
  const mock = createMockCodec({
    width: 1200,
    height: 500,
    sizeCalculator: () => 450 * 1024,
  });
  const res = await optimizeBannerImage(file, { codec: mock.codec });
  assert.equal(res.success, true);
  assert.equal(res.skipped, true);
  assert.equal(res.file, file);
  assert.equal(mock.getStats().decodeReleased, 1);
});

// 2. Large JPEG images are compressed & resized
console.log("\n2. Large JPEG compression & adaptive quality...");
await checkAsync("12 MB portrait/landscape photo compresses below 500 KB within 1200x1200", async () => {
  const original = makeFakeFile("iphone-photo.jpg", "image/jpeg", 12 * 1024 * 1024);
  const mock = createMockCodec({
    width: 4000,
    height: 3000,
    webpSupported: true,
    sizeCalculator: ({ quality }) => (quality > 0.78 ? 680 * 1024 : 420 * 1024),
  });
  const res = await optimizeProfilePhoto(original, { codec: mock.codec });
  assert.equal(res.success, true);
  assert.equal(res.skipped, false);
  assert.notEqual(res.file, original);
  assert.equal(original.size, 12 * 1024 * 1024, "Original File must never be mutated");
  assert.equal(original.name, "iphone-photo.jpg");
  assert.equal(res.width, 1200);
  assert.equal(res.height, 900);
  assert.equal(res.file.type, "image/webp");
  assert.equal(res.file.name, "iphone-photo.webp");
  assert.ok(res.file.size <= IMAGE_COMPRESSION_PRESETS.photo.targetBytes);
  assert.equal(mock.getStats().encodeCalls.length, 2, "Should stop once <= 500 KB");
  assert.equal(mock.getStats().surfaceReleased, 1);
  assert.equal(mock.getStats().decodeReleased, 1);
});

await checkAsync("14 MB banner compresses within 2000x1200 and ~1 MB target", async () => {
  const original = makeFakeFile("office-banner.jpeg", "image/jpeg", 14 * 1024 * 1024);
  const mock = createMockCodec({
    width: 4000,
    height: 2400,
    webpSupported: true,
    sizeCalculator: ({ quality }) => Math.round(quality * 1000 * 1024),
  });
  const res = await optimizeBannerImage(original, { codec: mock.codec });
  assert.equal(res.success, true);
  assert.equal(res.width, 2000);
  assert.equal(res.height, 1200);
  assert.ok(res.file.size <= IMAGE_COMPRESSION_PRESETS.banner.targetBytes);
  assert.ok(res.file.size < MAX_OPTIMIZED_IMAGE_BYTES);
  assert.equal(res.file.type, "image/webp");
});

await checkAsync("compressImageFile keeps original if re-encoding enlarges an unresized valid file", async () => {
  const original = makeFakeFile("already-compact.webp", "image/webp", 700 * 1024);
  const mock = createMockCodec({
    width: 1000,
    height: 1000,
    webpSupported: true,
    sizeCalculator: () => 900 * 1024,
  });
  const res = await compressImageFile(original, "photo", { codec: mock.codec });
  assert.equal(res.success, true);
  assert.equal(res.skipped, true);
  assert.equal(res.file, original);
});

// 3. PNG transparency is preserved
console.log("\n3. PNG transparency preservation...");
check("hasImageTransparency detects alpha < 255 and ignores opaque pixels", () => {
  assert.equal(hasImageTransparency(new Uint8ClampedArray([255, 255, 255, 255, 0, 0, 0, 255])), false);
  assert.equal(hasImageTransparency(new Uint8ClampedArray([255, 255, 255, 255, 0, 0, 0, 0])), true);
  assert.equal(hasImageTransparency(new Uint8ClampedArray([10, 20, 30, 128])), true);
});

await checkAsync("Transparent PNG converts to WebP when supported (preserves alpha)", async () => {
  const original = makeFakeFile("logo.png", "image/png", 2.5 * 1024 * 1024);
  const mock = createMockCodec({
    width: 1600,
    height: 1600,
    transparent: true,
    webpSupported: true,
    sizeCalculator: () => 280 * 1024,
  });
  const res = await optimizeProfilePhoto(original, { codec: mock.codec });
  assert.equal(res.success, true);
  assert.equal(res.file.type, "image/webp");
  assert.equal(res.file.name, "logo.webp");
  assert.ok(mock.getStats().encodeCalls.every((c) => c.mimeType !== "image/jpeg"));
});

await checkAsync("Transparent PNG falls back to PNG (NEVER JPEG) when WebP unsupported", async () => {
  const original = makeFakeFile("logo.png", "image/png", 2.5 * 1024 * 1024);
  const mock = createMockCodec({
    width: 1600,
    height: 1600,
    transparent: true,
    webpSupported: false,
    sizeCalculator: () => 750 * 1024,
  });
  const res = await optimizeProfilePhoto(original, { codec: mock.codec });
  assert.equal(res.success, true);
  assert.equal(res.file.type, "image/png");
  assert.equal(res.file.name, "logo.png");
  assert.ok(mock.getStats().encodeCalls.every((c) => c.mimeType !== "image/jpeg"));
});

await checkAsync("Opaque PNG falls back to JPEG when WebP unsupported", async () => {
  const original = makeFakeFile("photo.png", "image/png", 6 * 1024 * 1024);
  const mock = createMockCodec({
    width: 2400,
    height: 1800,
    transparent: false,
    webpSupported: false,
    sizeCalculator: ({ mimeType }) => (mimeType === "image/jpeg" ? 390 * 1024 : 2 * 1024 * 1024),
  });
  const res = await optimizeProfilePhoto(original, { codec: mock.codec });
  assert.equal(res.success, true);
  assert.equal(res.file.type, "image/jpeg");
  assert.equal(res.file.name, "photo.jpg");
});

// 4. Aspect ratio is preserved
console.log("\n4. Aspect ratio scaling...");
check("Landscape photo scales proportionally without distortion", () => {
  const s = computeScaledDimensions(4000, 3000, 1200, 1200);
  assert.deepEqual(s, { width: 1200, height: 900, resized: true });
});

check("Portrait photo scales proportionally without distortion", () => {
  const s = computeScaledDimensions(1800, 3600, 1200, 1200);
  assert.deepEqual(s, { width: 600, height: 1200, resized: true });
});

check("Wide banner scales by maxWidth while tall banner scales by maxHeight", () => {
  assert.deepEqual(computeScaledDimensions(4000, 1600, 2000, 1200), {
    width: 2000,
    height: 800,
    resized: true,
  });
  assert.deepEqual(computeScaledDimensions(1600, 2400, 2000, 1200), {
    width: 800,
    height: 1200,
    resized: true,
  });
});

// 5. Unsupported formats handled gracefully
console.log("\n5. Unsupported formats & corrupt decode...");
await checkAsync("Unsupported formats (GIF, SVG, PDF) return graceful errors without decoding", async () => {
  for (const [name, mime] of [
    ["anim.gif", "image/gif"],
    ["vector.svg", "image/svg+xml"],
    ["doc.pdf", "application/pdf"],
    ["unknown", ""],
  ]) {
    const file = makeFakeFile(name, mime, 10240);
    const res = await optimizeProfilePhoto(file);
    assert.equal(res.success, false);
    assert.ok(res.error.includes("Invalid file type"));
  }
});

await checkAsync("Corrupt image failure returns safe message with no technical leak", async () => {
  const file = makeFakeFile("corrupt.jpg", "image/jpeg", 2 * 1024 * 1024);
  const mock = createMockCodec({ width: 1000, height: 1000, throwOnDecode: true });
  const res = await optimizeProfilePhoto(file, { codec: mock.codec });
  assert.equal(res.success, false);
  assert.equal(res.error, "Unable to optimize this image. Please try another JPG, PNG or WebP image.");
});

// 6. Original files > 20 MB rejected
console.log("\n6. Original 20 MB limit...");
check("Files above 20 MB are rejected with clear limit message; exact 20 MB passes validation", () => {
  const tooLarge = makeFakeFile("huge.jpg", "image/jpeg", MAX_ORIGINAL_IMAGE_BYTES + 1);
  const errCheck = validateOriginalImageFile(tooLarge);
  assert.equal(errCheck.valid, false);
  assert.equal(errCheck.error, "This image is larger than the 20 MB upload limit.");

  const exactLimit = makeFakeFile("exact.jpg", "image/jpeg", MAX_ORIGINAL_IMAGE_BYTES);
  const okCheck = validateOriginalImageFile(exactLimit);
  assert.equal(okCheck.valid, true);
});

// 7. Optimized files >= 5 MB rejected
console.log("\n7. Hard 5 MB optimized output ceiling...");
await checkAsync("Optimized output still >= 5 MB is rejected and releases resources", async () => {
  const original = makeFakeFile("uncompressible.png", "image/png", 18 * 1024 * 1024);
  const mock = createMockCodec({
    width: 4000,
    height: 4000,
    transparent: true,
    webpSupported: true,
    sizeCalculator: () => 5.5 * 1024 * 1024,
  });
  const res = await optimizeProfilePhoto(original, { codec: mock.codec });
  assert.equal(res.success, false);
  assert.equal(res.error, "Unable to optimize this image. Please try another JPG, PNG or WebP image.");
  assert.equal(mock.getStats().surfaceReleased, 3);
  assert.equal(mock.getStats().decodeReleased, 1);

  const manualCheck = validateOptimizedImageFile(
    makeFakeFile("still-too-big.webp", "image/webp", MAX_OPTIMIZED_IMAGE_BYTES)
  );
  assert.equal(manualCheck.valid, false);
});

// 8–10. Photo, banner, delete, and server security integration
console.log("\n8-10. Upload/replacement/delete integration & server protections...");
check("app/dashboard/profile/page.js integrates compression, status messages, and preserves delete/save", () => {
  const src = fs.readFileSync(
    path.join(process.cwd(), "app/dashboard/profile/page.js"),
    "utf-8"
  );
  assert.ok(src.includes("optimizeProfilePhoto"));
  assert.ok(src.includes("optimizeBannerImage"));
  assert.ok(src.includes("Optimizing image..."));
  assert.ok(src.includes("Image ready to upload."));
  assert.ok(src.includes("Image uploaded successfully."));
  assert.ok(src.includes('fetch("/api/customer/photo"') && src.includes('method: "POST"'));
  assert.ok(src.includes('fetch("/api/customer/banner"') && src.includes('method: "POST"'));
  assert.ok(src.includes("handlePhotoRemove") && src.includes('method: "DELETE"'));
  assert.ok(src.includes("handleBannerRemove"));
  assert.ok(src.includes("CustomerGalleryManager"));
});

check("Server photo & banner routes preserve 5 MB limit, MIME list, and ownership checks unchanged", () => {
  const photoRoute = fs.readFileSync(
    path.join(process.cwd(), "app/api/customer/photo/route.js"),
    "utf-8"
  );
  const bannerRoute = fs.readFileSync(
    path.join(process.cwd(), "app/api/customer/banner/route.js"),
    "utf-8"
  );
  for (const route of [photoRoute, bannerRoute]) {
    assert.ok(route.includes("const MAX_FILE_SIZE = 5 * 1024 * 1024"));
    assert.ok(route.includes('const ALLOWED_MIME_TYPES = ["image/jpeg", "image/png", "image/webp"]'));
    assert.ok(route.includes("authenticateCustomer(request)"));
  }
  assert.ok(photoRoute.includes("getOwnedPhotoPath"));
  assert.ok(bannerRoute.includes("getOwnedBannerPath"));
  assert.deepEqual(ALLOWED_IMAGE_MIME_TYPES, ["image/jpeg", "image/png", "image/webp"]);
});

console.log(`\n=== SUMMARY: ${passed} passed, ${failed} failed ===`);
if (failed > 0) process.exit(1);
