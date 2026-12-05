/**
 * Test Suite: Phase 2 — Core Technical SEO Implementation
 *
 * Verifies:
 * 1. app/layout.js removes root canonical, homepage openGraph.url, and maximumScale=1
 *    while preserving metadataBase and accessible viewport settings.
 * 2. lib/seo.js and public marketing/product routes configure self-referencing
 *    canonical URLs and Open Graph/Twitter metadata; missing /products/[slug]
 *    keeps notFound() and returns explicit noindex metadata.
 * 3. app/robots.js allows /, disallows only broad internal prefixes, keeps
 *    /p/, /r/, and /review/ crawlable so noindex is observable, and references sitemap.xml.
 * 4. app/sitemap.js includes only approved public/product routes, deduplicates dynamic
 *    catalog entries, uses https://nfcista.vercel.app, and excludes legal drafts,
 *    customer profiles, QR codes, review pages, demo, auth, and private panels.
 * 5. Homepage ProductList links directly to /products, and security/Phase 1 headers
 *    in next.config.mjs remain intact.
 * 6. With --server (after npm run build) or SEO_TEST_BASE_URL, runs live HTTP assertions
 *    against /robots.txt, /sitemap.xml, canonicals, viewport, noindex routes, and headers.
 *
 * Run static/module checks: node scripts/test-seo-phase2.mjs
 * Run live server checks:   node scripts/test-seo-phase2.mjs --server
 */

import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import vm from "node:vm";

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

function readRel(rel) {
  return fs.readFileSync(path.join(process.cwd(), rel), "utf-8");
}

console.log("=== NFCISTA PHASE 2: CORE TECHNICAL SEO TESTS ===\n");

// 1. Root layout metadata & viewport
console.log("1. Checking app/layout.js metadata and accessible viewport...");
check("app/layout.js removes root canonical, root openGraph.url, and maximumScale: 1", () => {
  const src = readRel("app/layout.js");
  assert.ok(
    src.includes('metadataBase: new URL("https://nfcista.vercel.app")'),
    "Must keep metadataBase"
  );
  assert.ok(!src.includes("canonical:"), "Root layout must NOT define alternates.canonical");
  assert.ok(!/openGraph:\s*\{[\s\S]*?url:/m.test(src), "Root layout openGraph must NOT set url");
  assert.ok(!src.includes("maximumScale"), "viewport must NOT restrict maximumScale");
  assert.ok(!src.includes("userScalable"), "viewport must NOT restrict userScalable");
  assert.ok(src.includes('width: "device-width"') && src.includes("initialScale: 1"));
});

// 2. Shared metadata helper & route canonicals
console.log("\n2. Checking lib/seo.js and public route canonical/OG metadata...");
await checkAsync("lib/seo.js builds accurate self-referencing canonical and OG/Twitter metadata", async () => {
  const { buildPublicMetadata } = await import(
    pathToFileURL(path.join(process.cwd(), "lib/seo.js")).href
  );

  const homeMeta = buildPublicMetadata({
    title: "Home",
    description: "Desc",
    path: "/",
  });
  assert.equal(homeMeta.alternates.canonical, "https://nfcista.vercel.app/");
  assert.equal(homeMeta.openGraph.url, "https://nfcista.vercel.app/");

  const productsMeta = buildPublicMetadata({
    title: "Products",
    description: "Desc",
    path: "/products",
    image: "/images/product-showcase.png",
  });
  assert.equal(productsMeta.alternates.canonical, "https://nfcista.vercel.app/products");
  assert.equal(productsMeta.openGraph.url, "https://nfcista.vercel.app/products");
  assert.equal(productsMeta.openGraph.images[0].url, "/images/product-showcase.png");
  assert.equal(productsMeta.twitter.images[0], "/images/product-showcase.png");
});

const publicRouteChecks = [
  { file: "app/page.js", expectedPath: "https://nfcista.vercel.app/" },
  { file: "app/products/page.js", expectedPath: '"/products"' },
  {
    file: "app/products/digital-business-card/page.js",
    expectedPath: '"/products/digital-business-card"',
  },
  { file: "app/products/google-review/page.js", expectedPath: '"/products/google-review"' },
  { file: "app/products/instagram/page.js", expectedPath: '"/products/instagram"' },
  { file: "app/products/whatsapp/page.js", expectedPath: '"/products/whatsapp"' },
];

for (const item of publicRouteChecks) {
  check(`${item.file} configures self-referencing canonical & OG metadata`, () => {
    const src = readRel(item.file);
    assert.ok(src.includes(item.expectedPath), `${item.file} must set ${item.expectedPath}`);
    if (item.file !== "app/page.js") {
      assert.ok(src.includes("buildPublicMetadata"), `${item.file} should use buildPublicMetadata`);
    } else {
      assert.ok(src.includes("alternates:") && src.includes("openGraph:") && src.includes("twitter:"));
    }
  });
}

check("app/products/[slug]/page.js sets dynamic canonical/OG and explicit noindex when missing", () => {
  const src = readRel("app/products/[slug]/page.js");
  assert.ok(src.includes("buildPublicMetadata"));
  assert.ok(src.includes("/products/${"));
  assert.ok(src.includes("notFound()"));
  assert.match(src, /robots:\s*\{\s*index:\s*false,\s*follow:\s*false\s*\}/);
});

await checkAsync("app/products/[slug]/page.js getSafeProductImageUrl allows safe paths/HTTPS and rejects unsafe schemes", async () => {
  const src = readRel("app/products/[slug]/page.js");
  const fnMatch = src.match(/function getSafeProductImageUrl\([\s\S]*?\n\}/);
  assert.ok(fnMatch, "getSafeProductImageUrl must exist in app/products/[slug]/page.js");

  const sandbox = { URL };
  vm.runInNewContext(`${fnMatch[0]}\nthis.fn = getSafeProductImageUrl;`, sandbox);
  const sanitize = sandbox.fn;

  assert.equal(sanitize("/images/product.webp"), "/images/product.webp");
  assert.equal(sanitize("https://example.com/image.webp"), "https://example.com/image.webp");
  assert.equal(sanitize("//example.com/image.webp"), undefined);
  assert.equal(sanitize("/\\example.com/image.webp"), undefined);
  assert.equal(sanitize("http://example.com/image.webp"), undefined);
  assert.equal(sanitize("javascript:alert(1)"), undefined);
  assert.equal(sanitize("data:image/png;base64,iVBORw0KGgo="), undefined);
  assert.equal(sanitize(""), undefined);
  assert.equal(sanitize(null), undefined);

  const { buildPublicMetadata } = await import(
    pathToFileURL(path.join(process.cwd(), "lib/seo.js")).href
  );
  const fallbackMeta = buildPublicMetadata({
    title: "Test Product",
    description: "Desc",
    path: "/products/test",
    image: sanitize("//example.com/image.webp"),
  });
  assert.equal(fallbackMeta.openGraph.images, undefined);
  assert.equal(fallbackMeta.twitter.images, undefined);
});

// 3. robots.js validation
console.log("\n3. Checking app/robots.js configuration...");
check("app/robots.js meets crawl guidance and privacy requirements", () => {
  const src = readRel("app/robots.js");
  assert.ok(src.includes('userAgent: "*"'));
  assert.ok(src.includes('allow: "/"'));
  for (const prefix of ["/admin/", "/dashboard/", "/portal/", "/api/", "/dev/"]) {
    assert.ok(src.includes(`"${prefix}"`), `robots.js must disallow ${prefix}`);
  }
  for (const keepCrawlable of ['"/p/', '"/r/', '"/review/']) {
    assert.ok(!src.includes(keepCrawlable), `robots.js must NOT disallow ${keepCrawlable}`);
  }
  assert.ok(src.includes("sitemap.xml") && src.includes("NFCISTA_BASE_URL"));
});

// 4. sitemap.js validation
console.log("\n4. Checking app/sitemap.js configuration...");
check("app/sitemap.js includes only approved public/product routes and excludes private paths", () => {
  const src = readRel("app/sitemap.js");
  assert.ok(src.includes("NFCISTA_BASE_URL"));
  assert.ok(src.includes("/products"));
  for (const slug of ["digital-business-card", "google-review", "instagram", "whatsapp"]) {
    assert.ok(src.includes(slug), `sitemap.js must include ${slug}`);
  }
  assert.ok(src.includes("getPublicProducts"), "sitemap.js should read active catalog products");
  assert.ok(src.includes("seenSlugs"), "sitemap.js must deduplicate against static slugs");

  const forbiddenTerms = [
    "/privacy",
    "/terms",
    "/demo",
    "/login",
    "/forgot-password",
    "/reset-password",
    "/admin",
    "/dashboard",
    "/portal",
    "/api",
    "/dev",
    "/r/",
    "/p/",
    "/review",
    "getCustomer",
    "customers",
    "dynamic_qr",
  ];
  for (const term of forbiddenTerms) {
    assert.ok(!src.includes(`"${term}`), `sitemap.js must not reference ${term}`);
  }
  assert.ok(!src.includes("customers") && !src.includes("dynamic_qr"));
});

// 5. Homepage /products link & Security headers preservation
console.log("\n5. Checking homepage /products link and security header preservation...");
check("components/home/ProductList.jsx links to /products", () => {
  const src = readRel("components/home/ProductList.jsx");
  assert.ok(src.includes('href="/products"'), "Homepage ProductList should link to /products");
});

await checkAsync("next.config.mjs preserves security headers and /admin/qr-scan camera policy", async () => {
  const prevEnv = process.env.VERCEL_ENV;
  try {
    process.env.VERCEL_ENV = "production";
    const { default: nextConfig } = await import(
      `${pathToFileURL(path.join(process.cwd(), "next.config.mjs")).href}?t=${Date.now()}`
    );
    const rules = await nextConfig.headers();
    const globalRule = rules.find(
      (r) => r.source === "/(.*)" && r.headers.some((h) => h.key === "Content-Security-Policy")
    );
    assert.ok(globalRule);
    assert.ok(globalRule.headers.some((h) => h.key === "X-Frame-Options" && h.value === "DENY"));
    assert.ok(globalRule.headers.some((h) => h.key === "X-Content-Type-Options" && h.value === "nosniff"));

    const qrRule = rules.find((r) => r.source === "/admin/qr-scan");
    assert.ok(
      qrRule?.headers?.some(
        (h) =>
          h.key === "Permissions-Policy" &&
          h.value === "camera=(self), microphone=(), geolocation=()"
      ),
      "/admin/qr-scan camera override must remain intact"
    );
  } finally {
    if (prevEnv === undefined) delete process.env.VERCEL_ENV;
    else process.env.VERCEL_ENV = prevEnv;
  }
});

// 6. Optional live server HTTP checks (--server or SEO_TEST_BASE_URL)
const useServer = process.argv.includes("--server") || Boolean(process.env.SEO_TEST_BASE_URL);
if (useServer) {
  console.log("\n6. Running live HTTP checks against Next.js server...");
  let proc = null;
  let baseUrl = process.env.SEO_TEST_BASE_URL;

  try {
    if (!baseUrl) {
      const port = 3299;
      baseUrl = `http://127.0.0.1:${port}`;
      proc = spawn(
        process.execPath,
        [path.join(process.cwd(), "node_modules/next/dist/bin/next"), "start", "-p", String(port)],
        { cwd: process.cwd(), stdio: "ignore" }
      );
      for (let i = 0; i < 30; i++) {
        await new Promise((r) => setTimeout(r, 250));
        try {
          const ping = await fetch(baseUrl + "/robots.txt");
          if (ping.status > 0) break;
        } catch {
          // Wait for server readiness
        }
      }
    }

    await checkAsync("GET /robots.txt returns 200 text/plain with expected rules & sitemap", async () => {
      const res = await fetch(`${baseUrl}/robots.txt`);
      assert.equal(res.status, 200);
      assert.ok((res.headers.get("content-type") || "").includes("text/plain"));
      const txt = await res.text();
      assert.ok(txt.includes("Allow: /"));
      assert.ok(txt.includes("Sitemap: https://nfcista.vercel.app/sitemap.xml"));
      for (const prefix of ["/admin/", "/dashboard/", "/portal/", "/api/", "/dev/"]) {
        assert.ok(txt.includes(`Disallow: ${prefix}`), `Missing Disallow: ${prefix}`);
      }
      assert.ok(!txt.includes("/p/") && !txt.includes("/r/") && !txt.includes("/review/"));
    });

    await checkAsync("GET /sitemap.xml returns 200 valid XML with approved URLs only", async () => {
      const res = await fetch(`${baseUrl}/sitemap.xml`);
      assert.equal(res.status, 200);
      assert.ok((res.headers.get("content-type") || "").includes("xml"));
      const xml = await res.text();
      assert.ok(xml.includes("<urlset") && xml.includes("</urlset>"));

      const locs = [...xml.matchAll(/<loc>(.*?)<\/loc>/g)].map((m) => m[1]);
      for (const required of [
        "https://nfcista.vercel.app/",
        "https://nfcista.vercel.app/products",
        "https://nfcista.vercel.app/products/digital-business-card",
        "https://nfcista.vercel.app/products/google-review",
        "https://nfcista.vercel.app/products/instagram",
        "https://nfcista.vercel.app/products/whatsapp",
      ]) {
        assert.ok(locs.includes(required), `Sitemap missing ${required}`);
      }

      assert.equal(new Set(locs).size, locs.length, "Sitemap must have zero duplicate URLs");

      const blockedSubstrings = [
        "/privacy",
        "/terms",
        "/demo",
        "/p/",
        "/r/",
        "/review",
        "/login",
        "/forgot-password",
        "/reset-password",
        "/admin",
        "/dashboard",
        "/portal",
        "/api/",
        "/dev/",
      ];
      for (const loc of locs) {
        assert.ok(loc.startsWith("https://nfcista.vercel.app/"), `Unexpected origin in ${loc}`);
        for (const bad of blockedSubstrings) {
          assert.ok(!loc.includes(bad), `Forbidden URL in sitemap: ${loc}`);
        }
      }
    });

    const publicPages = [
      { path: "/", expectedCanonical: "https://nfcista.vercel.app", allowTrailingSlash: true },
      { path: "/products", expectedCanonical: "https://nfcista.vercel.app/products" },
      {
        path: "/products/digital-business-card",
        expectedCanonical: "https://nfcista.vercel.app/products/digital-business-card",
      },
      {
        path: "/products/google-review",
        expectedCanonical: "https://nfcista.vercel.app/products/google-review",
      },
      {
        path: "/products/instagram",
        expectedCanonical: "https://nfcista.vercel.app/products/instagram",
      },
      {
        path: "/products/whatsapp",
        expectedCanonical: "https://nfcista.vercel.app/products/whatsapp",
      },
    ];

    for (const p of publicPages) {
      await checkAsync(`${p.path} serves self-referencing canonical, og:url, and accessible viewport`, async () => {
        const res = await fetch(`${baseUrl}${p.path}`);
        assert.equal(res.status, 200);
        const html = await res.text();
        const canonical = html.match(/<link[^>]*rel=["']canonical["'][^>]*href=["']([^"']*)["']/i)?.[1];
        const ogUrl = html.match(/<meta[^>]*property=["']og:url["'][^>]*content=["']([^"']*)["']/i)?.[1];
        const viewport = html.match(/<meta[^>]*name=["']viewport["'][^>]*content=["']([^"']*)["']/i)?.[1] || "";

        if (p.allowTrailingSlash) {
          assert.ok(
            canonical === "https://nfcista.vercel.app" || canonical === "https://nfcista.vercel.app/",
            `Unexpected homepage canonical: ${canonical}`
          );
          assert.ok(
            ogUrl === "https://nfcista.vercel.app" || ogUrl === "https://nfcista.vercel.app/",
            `Unexpected homepage og:url: ${ogUrl}`
          );
        } else {
          assert.equal(canonical, p.expectedCanonical);
          assert.equal(ogUrl, p.expectedCanonical);
        }
        assert.ok(viewport.includes("width=device-width") && viewport.includes("initial-scale=1"));
        assert.ok(!viewport.includes("maximum-scale") && !viewport.includes("user-scalable=no"));
      });
    }

    const noindexPages = [
      "/login",
      "/forgot-password",
      "/reset-password",
      "/admin/login",
      "/privacy/data-request",
      "/demo",
      "/products/nonexistent-test",
      "/p/nonexistent-test",
    ];
    for (const route of noindexPages) {
      await checkAsync(`${route} has no homepage canonical and preserves noindex`, async () => {
        const res = await fetch(`${baseUrl}${route}`);
        const html = await res.text();
        const canonical = html.match(/<link[^>]*rel=["']canonical["'][^>]*href=["']([^"']*)["']/i)?.[1];
        assert.equal(canonical, undefined, `${route} must NOT inherit canonical (got ${canonical})`);
        const robotsMeta = html.match(/<meta[^>]*name=["']robots["'][^>]*content=["']([^"']*)["']/i)?.[1] || "";
        assert.ok(robotsMeta.includes("noindex"), `${route} must keep noindex meta`);
      });
    }

    await checkAsync("Security headers & /admin/qr-scan camera override remain intact", async () => {
      const homeRes = await fetch(`${baseUrl}/`);
      assert.ok(homeRes.headers.get("content-security-policy"));
      assert.equal(homeRes.headers.get("x-frame-options"), "DENY");
      assert.equal(homeRes.headers.get("x-content-type-options"), "nosniff");

      const qrRes = await fetch(`${baseUrl}/admin/qr-scan`, { redirect: "manual" });
      assert.equal(qrRes.status, 307);
      assert.equal(
        qrRes.headers.get("permissions-policy"),
        "camera=(self), microphone=(), geolocation=()"
      );
      assert.equal(qrRes.headers.get("x-robots-tag"), "noindex, nofollow, noarchive");
    });
  } finally {
    if (proc && !proc.killed) {
      proc.kill("SIGKILL");
    }
  }
}

console.log(`\n=== SUMMARY: ${passed} passed, ${failed} failed ===`);
if (failed > 0) process.exit(1);
