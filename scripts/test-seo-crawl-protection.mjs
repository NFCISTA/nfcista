/**
 * Test Suite: Phase 1 — Privacy & SEO Crawl Protection
 *
 * Verifies:
 * 1. noindex, nofollow layouts exist for /login, /forgot-password, /reset-password,
 *    /admin/login, and /privacy/data-request without modifying client/auth pages.
 * 2. /p/[slug] emits noindex, nofollow metadata (preserving OG/Twitter tags) and calls
 *    notFound() when missing, with branded Profile Unavailable UI in not-found.js.
 * 3. /review/[slug] fallback metadata branches emit noindex, nofollow.
 * 4. next.config.mjs adds X-Robots-Tag headers to private, auth, API, QR, review, dev, demo routes
 *    while preserving all existing security headers (CSP, X-Frame-Options, XCTO, Referrer, Permissions).
 * 5. next.config.mjs adds global X-Robots-Tag on VERCEL_ENV=preview and omits it in production.
 *
 * Run: node scripts/test-seo-crawl-protection.mjs
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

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

console.log("=== NFCISTA PHASE 1: PRIVACY & SEO CRAWL PROTECTION TESTS ===\n");

console.log("1. Checking noindex, nofollow layout wrappers...");
const layoutTargets = [
  "app/login/layout.js",
  "app/forgot-password/layout.js",
  "app/reset-password/layout.js",
  "app/admin/login/layout.js",
  "app/privacy/data-request/layout.js",
];

for (const rel of layoutTargets) {
  await checkAsync(`${rel} exports robots: { index: false, follow: false }`, async () => {
    const abs = path.join(process.cwd(), rel);
    assert.ok(fs.existsSync(abs), `${rel} must exist`);
    const mod = await import(pathToFileURL(abs).href);
    assert.deepEqual(mod.metadata?.robots, { index: false, follow: false });
    assert.equal(typeof mod.metadata?.title, "string");
    assert.ok(mod.metadata.title.length > 0);
  });
}

console.log("\n2. Checking /p/[slug] noindex metadata and 404 handling...");
check("app/p/[slug]/page.js sets noindex, nofollow and uses notFound() when missing", () => {
  const src = fs.readFileSync(path.join(process.cwd(), "app/p/[slug]/page.js"), "utf-8");
  const matches = src.match(/robots:\s*\{\s*index:\s*false,\s*follow:\s*false\s*\}/g) || [];
  assert.equal(matches.length, 2, "Both !customer and active customer branches must emit noindex, nofollow");
  assert.ok(src.includes('from "next/navigation"'), "Must import notFound from next/navigation");
  assert.ok(src.includes("notFound()"), "Must call notFound() for missing/inactive profiles");
  assert.ok(src.includes("openGraph:") && src.includes("twitter:"), "Must preserve social sharing metadata");
});

check("app/p/[slug]/not-found.js preserves branded Profile Unavailable UI", () => {
  const src = fs.readFileSync(path.join(process.cwd(), "app/p/[slug]/not-found.js"), "utf-8");
  assert.ok(src.includes("Profile Unavailable"));
  assert.ok(src.includes("Visit NFCISTA"));
  assert.ok(src.includes("NfcistaLogo"));
});

console.log("\n3. Checking /review/[slug] fallback metadata...");
check("app/review/[slug]/page.js emits noindex, nofollow across all generateMetadata branches", () => {
  const src = fs.readFileSync(path.join(process.cwd(), "app/review/[slug]/page.js"), "utf-8");
  const matches = src.match(/robots:\s*\{\s*index:\s*false,\s*follow:\s*false\s*\}/g) || [];
  assert.equal(matches.length, 3, "All 3 generateMetadata return paths must enforce noindex, nofollow");
});

console.log("\n4. Checking next.config.mjs X-Robots-Tag, security headers & Preview gating...");
await checkAsync("Production headers protect private/API/QR/dev routes without blocking / or /products", async () => {
  const prevEnv = process.env.VERCEL_ENV;
  try {
    process.env.VERCEL_ENV = "production";
    const configUrl = `${pathToFileURL(path.join(process.cwd(), "next.config.mjs")).href}?t=${Date.now()}`;
    const { default: nextConfig } = await import(configUrl);
    const rules = await nextConfig.headers();

    const globalRule = rules.find((r) => r.source === "/(.*)" && r.headers.some((h) => h.key === "Content-Security-Policy"));
    assert.ok(globalRule, "Global security header rule must remain intact");
    assert.ok(globalRule.headers.some((h) => h.key === "X-Frame-Options" && h.value === "DENY"));
    assert.ok(globalRule.headers.some((h) => h.key === "X-Content-Type-Options" && h.value === "nosniff"));
    assert.ok(globalRule.headers.some((h) => h.key === "Referrer-Policy"));
    assert.ok(globalRule.headers.some((h) => h.key === "Permissions-Policy"));
    assert.ok(!globalRule.headers.some((h) => h.key === "X-Robots-Tag"), "Production global rule must not add X-Robots-Tag");

    const previewGlobalRule = rules.find((r) => r.source === "/(.*)" && r.headers.some((h) => h.key === "X-Robots-Tag"));
    assert.equal(previewGlobalRule, undefined, "Global X-Robots-Tag must NOT trigger in production");

    const expectedSources = [
      "/admin",
      "/admin/:path*",
      "/dashboard",
      "/dashboard/:path*",
      "/portal",
      "/portal/:path*",
      "/login",
      "/forgot-password",
      "/reset-password",
      "/privacy/data-request",
      "/api/:path*",
      "/r/:path*",
      "/review/:path*",
      "/dev/:path*",
      "/demo",
    ];
    for (const s of expectedSources) {
      const rule = rules.find((r) => r.source === s && r.headers.some((h) => h.key === "X-Robots-Tag" && h.value === "noindex, nofollow, noarchive"));
      assert.ok(rule, `Missing X-Robots-Tag rule for ${s}`);
    }
  } finally {
    if (prevEnv === undefined) delete process.env.VERCEL_ENV;
    else process.env.VERCEL_ENV = prevEnv;
  }
});

await checkAsync("Vercel Preview (VERCEL_ENV=preview) enforces global X-Robots-Tag across /(.*)", async () => {
  const prevEnv = process.env.VERCEL_ENV;
  try {
    process.env.VERCEL_ENV = "preview";
    const configUrl = `${pathToFileURL(path.join(process.cwd(), "next.config.mjs")).href}?t=${Date.now() + 1}`;
    const { default: nextConfig } = await import(configUrl);
    const rules = await nextConfig.headers();
    const previewGlobalRule = rules.find(
      (r) =>
        r.source === "/(.*)" &&
        r.headers.some((h) => h.key === "X-Robots-Tag" && h.value === "noindex, nofollow, noarchive")
    );
    assert.ok(previewGlobalRule, "Preview deployment must enforce global X-Robots-Tag");
  } finally {
    if (prevEnv === undefined) delete process.env.VERCEL_ENV;
    else process.env.VERCEL_ENV = prevEnv;
  }
});

console.log(`\n=== SUMMARY: ${passed} passed, ${failed} failed ===`);
if (failed > 0) process.exit(1);
