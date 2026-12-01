const SEGMENT_REGEX = /^[a-zA-Z0-9._-]+$/;

/**
 * Resolves the expected Supabase origin from NEXT_PUBLIC_SUPABASE_URL if configured.
 */
function getConfiguredSupabaseOrigin() {
  const raw = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  if (!raw) return null;
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
      return null;
    }
    return parsed.origin;
  } catch {
    return null;
  }
}

/**
 * Safely extracts and validates a storage object path from a public Supabase Storage URL
 * before any service-role deletion is performed.
 *
 * Rejects:
 * - Invalid URLs, missing/invalid NEXT_PUBLIC_SUPABASE_URL, or unexpected origins
 * - Unexpected bucket / non-public-object paths
 * - Malformed or double-encoded percent sequences
 * - Backslashes, null bytes, empty segments, `.` or `..` traversal
 * - Any path that does not match an authenticated-customer ownership prefix + segment depth
 *
 * @param {object} params
 * @param {string} params.url - Stored URL to inspect
 * @param {string} params.bucket - Expected Supabase Storage bucket name
 * @param {Array<{ prefix: string, exactRemainingSegments: number }>} params.allowedRules
 * @param {string|null} [params.expectedOrigin] - Optional origin override (defaults to NEXT_PUBLIC_SUPABASE_URL origin)
 * @returns {string|null} Safe relative storage path inside `bucket`, or null if rejected
 */
export function extractOwnedStoragePath({
  url,
  bucket,
  allowedRules,
  expectedOrigin = getConfiguredSupabaseOrigin(),
}) {
  if (!url || typeof url !== "string" || !bucket || !Array.isArray(allowedRules) || allowedRules.length === 0) {
    return null;
  }

  let parsed;
  try {
    parsed = new URL(url.trim());
  } catch {
    return null;
  }

  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    return null;
  }

  if (!expectedOrigin || parsed.origin !== expectedOrigin) {
    return null;
  }

  const bucketPrefix = `/storage/v1/object/public/${bucket}/`;
  if (!parsed.pathname.startsWith(bucketPrefix)) {
    return null;
  }

  const rawRelative = parsed.pathname.slice(bucketPrefix.length);
  if (!rawRelative) {
    return null;
  }

  let decoded;
  try {
    decoded = decodeURIComponent(rawRelative);
  } catch {
    return null;
  }

  // Reject double-encoding (e.g. %252e), backslashes, null bytes, or traversal
  if (
    decoded.includes("%") ||
    decoded.includes("\\") ||
    decoded.includes("\0") ||
    decoded.includes("..") ||
    decoded.startsWith("/") ||
    decoded.endsWith("/")
  ) {
    return null;
  }

  const segments = decoded.split("/");
  if (segments.some((seg) => !seg || seg === "." || seg === ".." || !SEGMENT_REGEX.test(seg))) {
    return null;
  }

  for (const rule of allowedRules) {
    if (!rule?.prefix || !decoded.startsWith(rule.prefix)) {
      continue;
    }

    const remainder = decoded.slice(rule.prefix.length);
    if (!remainder) {
      continue;
    }

    const remainingSegments = remainder.split("/");
    if (remainingSegments.length === rule.exactRemainingSegments) {
      return decoded;
    }
  }

  return null;
}

/**
 * Ownership rules for customer profile photos (`profile-photos` bucket).
 * Path convention: customers/{auth_user_id}/{filename}
 */
export function getOwnedPhotoPath(url, authUserId) {
  if (!authUserId) return null;
  return extractOwnedStoragePath({
    url,
    bucket: "profile-photos",
    allowedRules: [{ prefix: `customers/${authUserId}/`, exactRemainingSegments: 1 }],
  });
}

/**
 * Ownership rules for customer profile banners (`profile-photos` bucket).
 * Path convention: customers/{auth_user_id}/banners/{filename}
 * (Also supports legacy admin-uploaded customers/cid-{customer_id}/banners/{filename})
 */
export function getOwnedBannerPath(url, authUserId, customerId = null) {
  const allowedRules = [];
  if (authUserId) {
    allowedRules.push({ prefix: `customers/${authUserId}/banners/`, exactRemainingSegments: 1 });
  }
  if (customerId) {
    allowedRules.push({ prefix: `customers/cid-${customerId}/banners/`, exactRemainingSegments: 1 });
  }
  if (allowedRules.length === 0) return null;

  return extractOwnedStoragePath({
    url,
    bucket: "profile-photos",
    allowedRules,
  });
}

/**
 * Ownership rules for customer gallery images (`gallery-images` bucket).
 * Path convention: gallery/{customer_id}/{item_id}/{filename}
 */
export function getOwnedGalleryImagePath(url, customerId, itemId) {
  if (!customerId || !itemId) return null;
  return extractOwnedStoragePath({
    url,
    bucket: "gallery-images",
    allowedRules: [{ prefix: `gallery/${customerId}/${itemId}/`, exactRemainingSegments: 1 }],
  });
}
