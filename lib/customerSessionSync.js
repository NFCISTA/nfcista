/**
 * Computes the remaining lifetime (in seconds) of a Supabase session's access token.
 * Prefers `session.expires_at` (Unix epoch seconds) so cookie maxAge reflects actual
 * remaining validity, falling back to `session.expires_in` or 3600s.
 * Returns null if the session has no access token or is already expired.
 *
 * @param {object} session
 * @param {number} [nowSeconds]
 * @returns {number|null}
 */
export function getRemainingTokenLifetime(
  session,
  nowSeconds = Math.floor(Date.now() / 1000)
) {
  if (!session?.access_token || typeof session.access_token !== "string") {
    return null;
  }

  if (typeof session.expires_at === "number" && Number.isFinite(session.expires_at)) {
    const remaining = Math.floor(session.expires_at - nowSeconds);
    if (remaining <= 0) return null;
    return remaining;
  }

  if (
    typeof session.expires_in === "number" &&
    Number.isFinite(session.expires_in) &&
    session.expires_in > 0
  ) {
    return Math.floor(session.expires_in);
  }

  return 3600;
}

/**
 * Creates a non-blocking, deduplicated synchronizer that keeps the HttpOnly
 * `sb-customer-token` cookie in sync via POST /api/session when Supabase
 * emits `TOKEN_REFRESHED`.
 */
export function createSessionSynchronizer({
  fetchImpl = (...args) => fetch(...args),
  endpoint = "/api/session",
} = {}) {
  let lastSyncedToken = null;
  let inFlightToken = null;

  return {
    reset() {
      lastSyncedToken = null;
      inFlightToken = null;
    },

    seed(token) {
      if (typeof token === "string" && token) {
        lastSyncedToken = token;
      }
    },

    syncIfRefreshed(event, session) {
      if (event !== "TOKEN_REFRESHED" || !session?.access_token) {
        return null;
      }

      const token = session.access_token;
      if (token === lastSyncedToken || token === inFlightToken) {
        return null;
      }

      const expiresIn = getRemainingTokenLifetime(session);
      if (!expiresIn) {
        return null;
      }

      inFlightToken = token;
      lastSyncedToken = token;

      // Defer fetch off the synchronous onAuthStateChange call stack so we never
      // block or deadlock Supabase's internal auth lock.
      return Promise.resolve()
        .then(() =>
          fetchImpl(endpoint, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              access_token: token,
              expires_in: expiresIn,
            }),
          })
        )
        .then((res) => {
          if (!res?.ok) {
            if (lastSyncedToken === token) {
              lastSyncedToken = null;
            }
            console.warn("[dashboard] Session cookie sync failed with status:", res?.status);
            return false;
          }
          return true;
        })
        .catch((err) => {
          if (lastSyncedToken === token) {
            lastSyncedToken = null;
          }
          console.warn(
            "[dashboard] Session cookie sync network error (non-fatal):",
            err?.message || "unknown error"
          );
          return false;
        })
        .finally(() => {
          if (inFlightToken === token) {
            inFlightToken = null;
          }
        });
    },
  };
}
