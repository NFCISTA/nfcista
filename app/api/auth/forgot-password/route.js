import { NextResponse } from "next/server";
import { supabase, isSupabaseConfigured } from "@/lib/supabaseClient";
import { checkRateLimit, getClientIp } from "@/lib/rateLimit";
import { NFCISTA_BASE_URL, NFCISTA_DEV_URL } from "@/lib/siteConfig";

export const dynamic = "force-dynamic";

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function normalizeOrigin(raw) {
  if (!raw || typeof raw !== "string") return null;
  const cleaned = raw.trim().replace(/\/+$/, "");
  if (!cleaned) return null;
  if (cleaned.startsWith("http://") || cleaned.startsWith("https://")) {
    return cleaned;
  }
  return `https://${cleaned}`;
}

function getAllowedOrigins() {
  const isPreview = process.env.VERCEL_ENV === "preview";
  const previewUrl = isPreview ? normalizeOrigin(process.env.VERCEL_URL) : null;
  const previewBranchUrl = isPreview ? normalizeOrigin(process.env.VERCEL_BRANCH_URL) : null;

  return [
    NFCISTA_BASE_URL,
    NFCISTA_DEV_URL,
    previewUrl,
    previewBranchUrl,
    normalizeOrigin(process.env.NEXT_PUBLIC_SITE_URL),
    normalizeOrigin(process.env.SITE_URL),
  ].filter(Boolean);
}

function resolveRecoveryRedirectUrl(request) {
  const allowedOrigins = getAllowedOrigins();
  const origin = normalizeOrigin(request.headers.get("origin"));

  if (origin) {
    if (!allowedOrigins.includes(origin)) {
      return { errorResponse: NextResponse.json({ error: "Forbidden: invalid request origin." }, { status: 403 }) };
    }
    return { redirectTo: `${origin}/reset-password` };
  }

  const fallbackOrigin =
    (process.env.VERCEL_ENV === "preview" ? normalizeOrigin(process.env.VERCEL_URL) : null) ||
    normalizeOrigin(process.env.NEXT_PUBLIC_SITE_URL) ||
    normalizeOrigin(process.env.SITE_URL) ||
    (process.env.NODE_ENV === "development" ? NFCISTA_DEV_URL : NFCISTA_BASE_URL);

  return { redirectTo: `${fallbackOrigin}/reset-password` };
}

/**
 * POST /api/auth/forgot-password
 *
 * Dedicated password-reset request endpoint.
 * - Rate-limits actual reset submissions (5 requests per 15 minutes per IP).
 * - Validates email and trusted request origin.
 * - Calls Supabase Auth resetPasswordForEmail with the resolved /reset-password redirect.
 * - Returns generic success messaging without leaking account existence.
 * - Handles Supabase errors explicitly rather than silently swallowing them.
 */
export async function POST(request) {
  const { redirectTo, errorResponse } = resolveRecoveryRedirectUrl(request);
  if (errorResponse) return errorResponse;

  // Apply rate limiting strictly to actual POST reset requests
  try {
    const ip = getClientIp(request);
    const forgotResult = await checkRateLimit(`${ip}:forgotpwd`, {
      limit: 5,
      windowMs: 15 * 60 * 1000,
    });

    if (!forgotResult.success) {
      return NextResponse.json(
        {
          error: "Too Many Requests",
          message: "Too many password reset requests. Please wait a few minutes before trying again.",
        },
        {
          status: 429,
          headers: {
            "Retry-After": String(forgotResult.reset || 900),
            "X-RateLimit-Limit": "5",
            "X-RateLimit-Remaining": "0",
            "X-RateLimit-Reset": String(forgotResult.reset || 900),
          },
        }
      );
    }
  } catch {
    // Fail-open on internal rate-limiter exception
  }

  let body;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid request body." }, { status: 400 });
  }

  const trimmedEmail = typeof body?.email === "string" ? body.email.trim().toLowerCase() : "";
  if (!trimmedEmail || trimmedEmail.length > 254 || !EMAIL_REGEX.test(trimmedEmail)) {
    return NextResponse.json(
      { error: "Please enter a valid email address." },
      { status: 400 }
    );
  }

  if (!isSupabaseConfigured || !supabase) {
    return NextResponse.json(
      { error: "Authentication service is temporarily unavailable. Please try again later." },
      { status: 503 }
    );
  }

  try {
    const { error } = await supabase.auth.resetPasswordForEmail(trimmedEmail, {
      redirectTo,
    });

    if (error) {
      console.error("[forgot-password] Supabase resetPasswordForEmail error:", error.message);

      const msg = (error.message || "").toLowerCase();
      if (
        error.status === 429 ||
        msg.includes("rate limit") ||
        msg.includes("too many requests") ||
        msg.includes("security purposes")
      ) {
        return NextResponse.json(
          {
            error: "Too Many Requests",
            message: "Too many password reset requests. Please wait a few minutes before trying again.",
          },
          { status: 429 }
        );
      }

      return NextResponse.json(
        { error: "Unable to process password reset request right now. Please try again later." },
        { status: 502 }
      );
    }

    return NextResponse.json({
      success: true,
      message: "If an account exists for that email, we have sent instructions to reset your password.",
    });
  } catch (err) {
    console.error("[forgot-password] Unexpected reset error:", err?.message || err);
    return NextResponse.json(
      { error: "Unable to process password reset request right now. Please try again later." },
      { status: 502 }
    );
  }
}
