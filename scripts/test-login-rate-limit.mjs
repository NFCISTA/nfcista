/**
 * Test Suite for Customer /login Rate Limiting in proxy.js
 *
 * Verifies:
 * 1. >10 GET /login requests do not trigger 429 or consume ${ip}:custlogin quota.
 * 2. Next.js prefetch / RSC requests (?_rsc, next-router-prefetch, purpose, sec-purpose, x-middleware-prefetch)
 *    do not consume quota.
 * 3. HEAD and OPTIONS requests to /login do not consume quota.
 * 4. Existing POST /login rate-limit behavior (10 requests / 5 minutes) remains intact.
 * 5. 429 response headers (Retry-After, X-RateLimit-Limit, X-RateLimit-Remaining, X-RateLimit-Reset) are correct.
 *
 * Run: node scripts/test-login-rate-limit.mjs
 */

import assert from "assert";
import path from "path";
import { register } from "node:module";
import { pathToFileURL } from "node:url";

const projectRoot = process.cwd();
const loaderSource = `
  import path from "node:path";
  import fs from "node:fs";
  import { pathToFileURL } from "node:url";

  const root = ${JSON.stringify(projectRoot)};

  export async function resolve(specifier, context, nextResolve) {
    if (specifier === "next/server") {
      return nextResolve("next/server.js", context);
    }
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

process.env.NEXT_PUBLIC_SUPABASE_URL ||= "https://test-project.supabase.co";
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||= "sb_publishable_test_key";

const { proxy } = await import("../proxy.js");

let passed = 0;
let failed = 0;

function ok(msg) {
  console.log(`  PASS: ${msg}`);
  passed++;
}

function err(msg, detail) {
  console.error(`  FAIL: ${msg}${detail ? " — " + detail : ""}`);
  failed++;
}

function makeRequest(url, options = {}) {
  const req = new Request(url, options);
  req.nextUrl = new URL(url);
  return req;
}

async function runTests() {
  console.log("=== NFCISTA /login RATE-LIMIT TESTS ===\n");

  const testIp = `198.51.100.${Math.floor(Math.random() * 200) + 10}`;

  // 1. >10 GET /login requests must pass without 429
  try {
    for (let i = 0; i < 15; i++) {
      const req = makeRequest("https://nfcista.vercel.app/login", {
        method: "GET",
        headers: { "x-real-ip": testIp },
      });
      const res = await proxy(req);
      assert.strictEqual(res.status, 200, `GET #${i + 1} expected 200, got ${res.status}`);
    }
    ok("15 consecutive GET /login requests passed without 429");
  } catch (e) {
    err("GET /login requests", e.message);
  }

  // 2. Next.js prefetch and RSC requests must not consume quota
  try {
    const prefetchCases = [
      { url: "https://nfcista.vercel.app/login?_rsc=1a2b3c", headers: { "x-real-ip": testIp } },
      { url: "https://nfcista.vercel.app/login", headers: { "x-real-ip": testIp, "next-router-prefetch": "1" } },
      { url: "https://nfcista.vercel.app/login", headers: { "x-real-ip": testIp, purpose: "prefetch" } },
      { url: "https://nfcista.vercel.app/login", headers: { "x-real-ip": testIp, "sec-purpose": "prefetch" } },
      { url: "https://nfcista.vercel.app/login", headers: { "x-real-ip": testIp, "x-middleware-prefetch": "1" } },
    ];

    for (let round = 0; round < 3; round++) {
      for (const tc of prefetchCases) {
        const req = makeRequest(tc.url, { method: "GET", headers: tc.headers });
        const res = await proxy(req);
        assert.strictEqual(res.status, 200, `Prefetch request should return 200, got ${res.status}`);
      }
    }
    ok("15 Next.js prefetch/RSC requests passed without 429 or quota consumption");
  } catch (e) {
    err("Prefetch/RSC requests", e.message);
  }

  // 3. HEAD and OPTIONS requests must not consume quota
  try {
    for (let i = 0; i < 6; i++) {
      const headReq = makeRequest("https://nfcista.vercel.app/login", {
        method: "HEAD",
        headers: { "x-real-ip": testIp },
      });
      const headRes = await proxy(headReq);
      assert.strictEqual(headRes.status, 200, `HEAD #${i + 1} expected 200, got ${headRes.status}`);

      const optReq = makeRequest("https://nfcista.vercel.app/login", {
        method: "OPTIONS",
        headers: { "x-real-ip": testIp },
      });
      const optRes = await proxy(optReq);
      assert.strictEqual(optRes.status, 200, `OPTIONS #${i + 1} expected 200, got ${optRes.status}`);
    }
    ok("HEAD and OPTIONS /login requests passed without 429 or quota consumption");
  } catch (e) {
    err("HEAD/OPTIONS requests", e.message);
  }

  // 4. POST /login still enforces 10 requests / 5 min (proving none of the above consumed quota)
  try {
    for (let i = 0; i < 10; i++) {
      const postReq = makeRequest("https://nfcista.vercel.app/login", {
        method: "POST",
        headers: { "x-real-ip": testIp },
      });
      const res = await proxy(postReq);
      assert.strictEqual(res.status, 200, `POST #${i + 1} expected 200, got ${res.status}`);
    }
    ok("All 10 POST /login requests succeeded (prior GET/prefetch/HEAD/OPTIONS consumed 0 quota)");

    // 11th POST must be rate-limited (429) with proper headers
    const blockedReq = makeRequest("https://nfcista.vercel.app/login", {
      method: "POST",
      headers: { "x-real-ip": testIp },
    });
    const blockedRes = await proxy(blockedReq);
    assert.strictEqual(blockedRes.status, 429, `11th POST expected 429, got ${blockedRes.status}`);

    const body = await blockedRes.json();
    assert.strictEqual(body.error, "Too Many Requests");
    assert.strictEqual(blockedRes.headers.get("X-RateLimit-Limit"), "10");
    assert.strictEqual(blockedRes.headers.get("X-RateLimit-Remaining"), "0");
    const retryAfter = Number(blockedRes.headers.get("Retry-After"));
    const resetHeader = Number(blockedRes.headers.get("X-RateLimit-Reset"));
    assert.ok(retryAfter > 0 && retryAfter <= 300, `Retry-After invalid: ${retryAfter}`);
    assert.strictEqual(retryAfter, resetHeader, "Retry-After should match X-RateLimit-Reset");
    ok("11th POST /login returned 429 with valid Retry-After and X-RateLimit-* headers");
  } catch (e) {
    err("POST /login rate-limit enforcement", e.message);
  }

  // 5. Even after POST quota is exhausted, GET /login page still loads
  try {
    const getAfterLimit = makeRequest("https://nfcista.vercel.app/login", {
      method: "GET",
      headers: { "x-real-ip": testIp },
    });
    const res = await proxy(getAfterLimit);
    assert.strictEqual(res.status, 200, `GET /login after POST limit expected 200, got ${res.status}`);
    ok("GET /login still returns 200 even after POST /login quota is exhausted");
  } catch (e) {
    err("GET /login after POST exhaustion", e.message);
  }

  // 6. POST /login cannot bypass rate-limit using prefetch headers or ?_rsc=1
  try {
    const bypassAttempts = [
      { url: "https://nfcista.vercel.app/login?_rsc=1", headers: { "x-real-ip": testIp } },
      { url: "https://nfcista.vercel.app/login", headers: { "x-real-ip": testIp, "next-router-prefetch": "1" } },
      { url: "https://nfcista.vercel.app/login", headers: { "x-real-ip": testIp, purpose: "prefetch" } },
    ];
    for (const attempt of bypassAttempts) {
      const req = makeRequest(attempt.url, { method: "POST", headers: attempt.headers });
      const res = await proxy(req);
      assert.strictEqual(res.status, 429, `POST bypass attempt to ${attempt.url} expected 429, got ${res.status}`);
    }
    ok("POST /login cannot be bypassed using prefetch headers or ?_rsc=1");
  } catch (e) {
    err("POST /login prefetch bypass protection", e.message);
  }

  console.log(`\n=== SUMMARY: ${passed} passed, ${failed} failed ===`);
  if (failed > 0) process.exit(1);
}

runTests().catch((e) => {
  console.error("Test runner crashed:", e);
  process.exit(1);
});
