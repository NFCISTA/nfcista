/**
 * Test Suite for Forgot-Password Rate Limiting & Endpoint Behavior
 *
 * Verifies:
 * 1. GET /forgot-password does NOT consume the forgotpwd rate-limit quota.
 * 2. Next.js prefetch requests to /forgot-password do NOT consume the quota.
 * 3. POST /api/auth/forgot-password enforces 5 requests / 15 min per IP.
 * 4. Supabase errors (429 rate limit, 5xx service error) are handled explicitly.
 * 5. Valid requests return generic anti-enumeration response and use trusted origin.
 * 6. app/forgot-password/page.js calls /api/auth/forgot-password instead of Supabase directly.
 *
 * Run: node scripts/test-forgot-password-rate-limit.mjs
 */

import assert from "assert";
import fs from "fs";
import path from "path";
import { register } from "node:module";
import { pathToFileURL } from "node:url";

// Lightweight Node ESM resolver hook for Next.js `@/` alias, `next/server`, and extensionless local imports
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
register(`data:text/javascript;base64,${Buffer.from(loaderSource).toString("base64")}`, pathToFileURL(path.join(projectRoot, "package.json")));

process.env.NEXT_PUBLIC_SUPABASE_URL ||= "https://test-project.supabase.co";
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||= "sb_publishable_test_key";

const { checkRateLimit } = await import("../lib/rateLimit.js");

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

async function runTests() {
  console.log("=== NFCISTA FORGOT-PASSWORD RATE LIMIT & API TESTS ===\n");

  // ── 1. Static verification of proxy.js & app/forgot-password/page.js ─────
  console.log("1. Static verification of proxy.js, page.js, and route.js...");
  const proxyCode = fs.readFileSync("proxy.js", "utf-8");
  const pageCode = fs.readFileSync("app/forgot-password/page.js", "utf-8");
  const routeCode = fs.readFileSync("app/api/auth/forgot-password/route.js", "utf-8");

  if (!proxyCode.includes(":forgotpwd") && proxyCode.includes('pathname === "/forgot-password"')) {
    ok("proxy.js no longer rate-limits GET/prefetch requests to /forgot-password");
  } else {
    err("proxy.js still contains :forgotpwd rate-limiting");
  }

  if (pageCode.includes('fetch("/api/auth/forgot-password"') && !pageCode.includes("resetPasswordForEmail")) {
    ok("app/forgot-password/page.js delegates to POST /api/auth/forgot-password");
  } else {
    err("app/forgot-password/page.js does not delegate cleanly to /api/auth/forgot-password");
  }

  if (
    routeCode.includes("checkRateLimit") &&
    routeCode.includes(":forgotpwd") &&
    routeCode.includes("resetPasswordForEmail") &&
    routeCode.includes("status: 429") &&
    routeCode.includes("status: 502")
  ) {
    ok("app/api/auth/forgot-password/route.js implements rate-limiting, Supabase call, and error handling");
  } else {
    err("app/api/auth/forgot-password/route.js missing expected security or error handling");
  }

  // ── 2. Simulate proxy.js GET & Prefetch behavior ─────────────────────────
  console.log("\n2. Simulating GET and Next.js prefetch to /forgot-password...");
  const { proxy } = await import("../proxy.js");
  const testIp = `203.0.113.${Math.floor(Math.random() * 200) + 10}`;

  for (let i = 0; i < 8; i++) {
    const getReq = new Request("https://nfcista.vercel.app/forgot-password", {
      method: "GET",
      headers: { "x-real-ip": testIp },
    });
    getReq.nextUrl = new URL("https://nfcista.vercel.app/forgot-password");
    const res = await proxy(getReq);
    assert.strictEqual(res.status, 200, `GET #${i + 1} should pass through with 200`);
  }
  ok("8 consecutive GET /forgot-password requests passed without 429");

  for (let i = 0; i < 8; i++) {
    const prefetchReq = new Request("https://nfcista.vercel.app/forgot-password?_rsc=abc", {
      method: "GET",
      headers: {
        "x-real-ip": testIp,
        purpose: "prefetch",
        "next-router-prefetch": "1",
      },
    });
    prefetchReq.nextUrl = new URL("https://nfcista.vercel.app/forgot-password");
    const res = await proxy(prefetchReq);
    assert.strictEqual(res.status, 200, `Prefetch #${i + 1} should pass through with 200`);
  }
  ok("8 consecutive Next.js prefetch requests passed without 429");

  // Confirm the :forgotpwd quota for testIp is still completely untouched (5 remaining before this check)
  const quotaCheck = await checkRateLimit(`${testIp}:forgotpwd`, {
    limit: 5,
    windowMs: 15 * 60 * 1000,
  });
  if (quotaCheck.success && quotaCheck.remaining === 4) {
    ok("GET and prefetch requests consumed 0 of the :forgotpwd quota");
  } else {
    err("GET/prefetch consumed quota unexpectedly", JSON.stringify(quotaCheck));
  }

  // ── 3. Test POST /api/auth/forgot-password rate limit & responses ────────
  console.log("\n3. Testing POST /api/auth/forgot-password handler...");
  const { POST } = await import("../app/api/auth/forgot-password/route.js");
  const { supabase } = await import("../lib/supabaseClient.js");

  const originalResetFn = supabase.auth.resetPasswordForEmail;
  let capturedRedirectTo = null;

  try {
    // 3a. Invalid email -> 400 (consumes 1 request from fresh IP)
    const apiIp = `198.51.100.${Math.floor(Math.random() * 200) + 10}`;
    const invalidRes = await POST(
      new Request("https://nfcista.vercel.app/api/auth/forgot-password", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          origin: "https://nfcista.vercel.app",
          "x-real-ip": apiIp,
        },
        body: JSON.stringify({ email: "not-an-email" }),
      })
    );
    assert.strictEqual(invalidRes.status, 400);
    ok("Invalid email rejected with 400");

    // 3b. Untrusted origin -> 403 (rejected before consuming rate limit)
    const badOriginRes = await POST(
      new Request("https://nfcista.vercel.app/api/auth/forgot-password", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          origin: "https://evil.example.com",
          "x-real-ip": apiIp,
        },
        body: JSON.stringify({ email: "user@example.com" }),
      })
    );
    assert.strictEqual(badOriginRes.status, 403);
    ok("Untrusted origin rejected with 403");

    // 3c. Supabase generic error -> 502 (request #2)
    supabase.auth.resetPasswordForEmail = async () => ({
      data: {},
      error: { message: "Upstream auth outage", status: 500 },
    });
    const supaErrRes = await POST(
      new Request("https://nfcista.vercel.app/api/auth/forgot-password", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          origin: "https://nfcista.vercel.app",
          "x-real-ip": apiIp,
        },
        body: JSON.stringify({ email: "user@example.com" }),
      })
    );
    assert.strictEqual(supaErrRes.status, 502);
    ok("Supabase upstream error returns 502 instead of silently succeeding");

    // 3d. Supabase 429 error -> 429 (request #3)
    supabase.auth.resetPasswordForEmail = async () => ({
      data: {},
      error: { message: "For security purposes, you can only request this after 60 seconds.", status: 429 },
    });
    const supaRateRes = await POST(
      new Request("https://nfcista.vercel.app/api/auth/forgot-password", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          origin: "https://nfcista.vercel.app",
          "x-real-ip": apiIp,
        },
        body: JSON.stringify({ email: "user@example.com" }),
      })
    );
    assert.strictEqual(supaRateRes.status, 429);
    ok("Supabase 429 rate limit error surfaced as 429");

    // 3e. Valid request on Preview origin -> 200 generic response + preview redirectTo (request #4)
    process.env.VERCEL_ENV = "preview";
    process.env.VERCEL_URL = "nfcista-test123-nfcista.vercel.app";
    supabase.auth.resetPasswordForEmail = async (_email, opts) => {
      capturedRedirectTo = opts?.redirectTo;
      return { data: {}, error: null };
    };
    const okRes = await POST(
      new Request("https://nfcista-test123-nfcista.vercel.app/api/auth/forgot-password", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          origin: "https://nfcista-test123-nfcista.vercel.app",
          "x-real-ip": apiIp,
        },
        body: JSON.stringify({ email: "Customer@Example.com " }),
      })
    );
    assert.strictEqual(okRes.status, 200);
    const okBody = await okRes.json();
    assert.strictEqual(okBody.success, true);
    assert.strictEqual(
      capturedRedirectTo,
      "https://nfcista-test123-nfcista.vercel.app/reset-password"
    );
    ok("Valid POST succeeds with generic message and exact Preview redirectTo");

    // 3f. 5th request allowed, 6th request from same IP blocked with 429
    const fifthRes = await POST(
      new Request("https://nfcista.vercel.app/api/auth/forgot-password", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          origin: "https://nfcista.vercel.app",
          "x-real-ip": apiIp,
        },
        body: JSON.stringify({ email: "user@example.com" }),
      })
    );
    assert.strictEqual(fifthRes.status, 200);

    const sixthRes = await POST(
      new Request("https://nfcista.vercel.app/api/auth/forgot-password", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          origin: "https://nfcista.vercel.app",
          "x-real-ip": apiIp,
        },
        body: JSON.stringify({ email: "user@example.com" }),
      })
    );
    assert.strictEqual(sixthRes.status, 429);
    const sixthBody = await sixthRes.json();
    assert.strictEqual(sixthBody.error, "Too Many Requests");
    ok("6th POST request from same IP is blocked with 429 Too Many Requests");
  } finally {
    supabase.auth.resetPasswordForEmail = originalResetFn;
    delete process.env.VERCEL_ENV;
    delete process.env.VERCEL_URL;
  }

  console.log(`\n=== SUMMARY: ${passed} passed, ${failed} failed ===`);
  if (failed > 0) process.exit(1);
}

runTests().catch((e) => {
  console.error("Test runner failed:", e);
  process.exit(1);
});
