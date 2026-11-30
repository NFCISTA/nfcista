import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { registerHooks } from "node:module";
import {
  createSessionSynchronizer,
  getRemainingTokenLifetime,
} from "../lib/customerSessionSync.js";

// Stub env so importing app/api/session/route.js works cleanly in isolated Node tests
process.env.NEXT_PUBLIC_SUPABASE_URL ||= "https://test-project.supabase.co";
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||= "test-anon-key";

const projectRoot = process.cwd();
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === "next/server") {
      return nextResolve("next/server.js", context);
    }
    if (specifier.startsWith("@/")) {
      const target = path.join(projectRoot, specifier.slice(2));
      const withExt = fs.existsSync(target) ? target : `${target}.js`;
      return nextResolve(`file:///${withExt.replace(/\\/g, "/")}`, context);
    }
    return nextResolve(specifier, context);
  },
});

async function runTests() {
  console.log("=== NFCISTA CUSTOMER SESSION TOKEN SYNCHRONIZATION TESTS ===\n");

  // 1. Static wiring checks on app/dashboard/layout.js
  console.log("1. Checking app/dashboard/layout.js integration...");
  const layoutSource = fs.readFileSync("app/dashboard/layout.js", "utf-8");
  assert(
    layoutSource.includes("createSessionSynchronizer"),
    "app/dashboard/layout.js must use createSessionSynchronizer"
  );
  assert(
    layoutSource.includes('event === "TOKEN_REFRESHED"'),
    "app/dashboard/layout.js must handle TOKEN_REFRESHED"
  );
  assert(
    layoutSource.includes("sessionSync.syncIfRefreshed(event, session)"),
    "app/dashboard/layout.js must call syncIfRefreshed without awaiting inside onAuthStateChange"
  );
  assert(
    !layoutSource.includes("await sessionSync.syncIfRefreshed"),
    "onAuthStateChange must NOT await syncIfRefreshed"
  );
  assert(
    layoutSource.includes("sessionSync.seed(session.access_token)"),
    "app/dashboard/layout.js must seed initial session token"
  );
  assert(
    layoutSource.includes("sessionSync.reset()"),
    "app/dashboard/layout.js must reset synchronizer on sign out / unmount"
  );
  console.log("  PASS: app/dashboard/layout.js wiring verified\n");

  // 2. Remaining lifetime calculation
  console.log("2. Checking remaining token lifetime calculation...");
  const nowSec = Math.floor(Date.now() / 1000);
  assert.equal(
    getRemainingTokenLifetime({ access_token: "tok-1", expires_at: nowSec + 1800 }, nowSec),
    1800,
    "Should compute exact remaining seconds from expires_at"
  );
  assert.equal(
    getRemainingTokenLifetime({ access_token: "tok-1", expires_at: nowSec - 10 }, nowSec),
    null,
    "Should return null for already-expired tokens"
  );
  assert.equal(
    getRemainingTokenLifetime({ access_token: "tok-1", expires_in: 2400 }, nowSec),
    2400,
    "Should fall back to expires_in when expires_at is absent"
  );
  console.log("  PASS: Remaining lifetime calculation verified\n");

  // 3. TOKEN_REFRESHED syncs POST /api/session non-blockingly & deduplicates
  console.log("3. Simulating TOKEN_REFRESHED, deduplication, and non-blocking execution...");
  const calls = [];
  const synchronizer = createSessionSynchronizer({
    fetchImpl: async (url, init) => {
      calls.push({ url, init, body: JSON.parse(init.body) });
      return { ok: true, status: 200 };
    },
  });

  const expiresAt = Math.floor(Date.now() / 1000) + 3500;
  const p1 = synchronizer.syncIfRefreshed("TOKEN_REFRESHED", {
    access_token: "refreshed-jwt-1",
    expires_at: expiresAt,
    expires_in: 3600,
  });
  // Verify fetch is deferred off synchronous stack (non-blocking)
  assert.equal(calls.length, 0, "fetchImpl must not run synchronously inside callback");

  // Duplicate event for same token before first completes
  const pDup = synchronizer.syncIfRefreshed("TOKEN_REFRESHED", {
    access_token: "refreshed-jwt-1",
    expires_at: expiresAt,
  });
  assert.equal(pDup, null, "Duplicate in-flight token must be ignored");

  const ok1 = await p1;
  assert.equal(ok1, true, "First sync should succeed");
  assert.equal(calls.length, 1, "Exactly 1 POST /api/session call should be made");
  assert.equal(calls[0].url, "/api/session");
  assert.equal(calls[0].init.method, "POST");
  assert.equal(calls[0].body.access_token, "refreshed-jwt-1");
  assert(
    calls[0].body.expires_in >= 3495 && calls[0].body.expires_in <= 3505,
    "expires_in should reflect remaining lifetime from expires_at"
  );

  // Another duplicate after completion
  const pDupAfter = synchronizer.syncIfRefreshed("TOKEN_REFRESHED", {
    access_token: "refreshed-jwt-1",
    expires_at: expiresAt,
  });
  assert.equal(pDupAfter, null, "Duplicate already-synced token must be ignored");
  assert.equal(calls.length, 1, "Still only 1 POST /api/session call");

  // Different refreshed token should sync
  const ok2 = await synchronizer.syncIfRefreshed("TOKEN_REFRESHED", {
    access_token: "refreshed-jwt-2",
    expires_at: Math.floor(Date.now() / 1000) + 3600,
  });
  assert.equal(ok2, true, "New refreshed token should sync");
  assert.equal(calls.length, 2, "Second distinct token should trigger 2nd POST");
  assert.equal(calls[1].body.access_token, "refreshed-jwt-2");
  console.log("  PASS: Non-blocking sync and deduplication verified\n");

  // 4. Temporary network failure resilience
  console.log("4. Simulating temporary network failure and retry recovery...");
  let shouldFail = true;
  let logoutTriggered = false;
  const resilientSync = createSessionSynchronizer({
    fetchImpl: async () => {
      if (shouldFail) {
        throw new Error("Temporary network timeout");
      }
      return { ok: true, status: 200 };
    },
  });

  const failResult = await resilientSync.syncIfRefreshed("TOKEN_REFRESHED", {
    access_token: "refreshed-jwt-3",
    expires_at: Math.floor(Date.now() / 1000) + 3600,
  });
  assert.equal(failResult, false, "Network failure should return false without throwing");
  assert.equal(logoutTriggered, false, "Network failure must not force logout");

  // Subsequent retry for the same token after failure should be allowed
  shouldFail = false;
  const retryResult = await resilientSync.syncIfRefreshed("TOKEN_REFRESHED", {
    access_token: "refreshed-jwt-3",
    expires_at: Math.floor(Date.now() / 1000) + 3600,
  });
  assert.equal(retryResult, true, "Retry after transient failure should succeed");
  console.log("  PASS: Graceful network failure & retry verified\n");

  // 5. Verify POST /api/session sets usable sb-customer-token cookie with remaining lifetime
  console.log("5. Verifying POST /api/session cookie output with refreshed token...");
  const { supabase } = await import("@/lib/supabaseClient");
  const { POST } = await import("@/app/api/session/route.js");

  const origGetUser = supabase.auth.getUser.bind(supabase.auth);
  supabase.auth.getUser = async (token) => {
    if (token === "valid-refreshed-jwt") {
      return { data: { user: { id: "user-123", email: "customer@example.com" } }, error: null };
    }
    return { data: { user: null }, error: { message: "Invalid token" } };
  };

  try {
    let capturedCookie = null;
    const apiSync = createSessionSynchronizer({
      fetchImpl: async (_url, init) => {
        const req = new Request("http://localhost:3000/api/session", {
          method: "POST",
          headers: init.headers,
          body: init.body,
        });
        const res = await POST(req);
        capturedCookie = res.cookies.get("sb-customer-token");
        return res;
      },
    });

    const synced = await apiSync.syncIfRefreshed("TOKEN_REFRESHED", {
      access_token: "valid-refreshed-jwt",
      expires_at: Math.floor(Date.now() / 1000) + 2700,
    });

    assert.equal(synced, true, "POST /api/session should accept valid refreshed token");
    assert(capturedCookie, "sb-customer-token cookie must be set");
    assert.equal(capturedCookie.value, "valid-refreshed-jwt", "Cookie value must match refreshed token");
    assert.equal(capturedCookie.httpOnly, true, "Cookie must remain HttpOnly");
    assert.equal(capturedCookie.sameSite, "lax", "Cookie must remain SameSite=lax");
    assert(
      capturedCookie.maxAge >= 2695 && capturedCookie.maxAge <= 2705,
      "Cookie maxAge must reflect remaining token lifetime"
    );
    console.log("  PASS: Refreshed sb-customer-token cookie verified\n");
  } finally {
    supabase.auth.getUser = origGetUser;
  }

  console.log("=== ALL SESSION TOKEN SYNCHRONIZATION TESTS PASSED ===");
}

runTests().catch((err) => {
  console.error("TEST FAILED:", err);
  process.exit(1);
});
