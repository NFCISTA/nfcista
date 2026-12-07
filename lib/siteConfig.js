/**
 * NFCISTA Site Configuration
 *
 * Centralized constants for the public-facing NFCISTA application.
 * These values are used by server and client utilities/components.
 */

/**
 * The stable public base URL for NFCISTA's production deployment.
 * Used to build stable QR redirect URLs in the form:
 *   https://nfcista.vercel.app/r/[cardCode]
 *
 * When the production domain changes, update ONLY this constant.
 */
export const NFCISTA_BASE_URL = "https://nfcista.vercel.app";
export const NFCISTA_DEV_URL = "http://localhost:3000";

/**
 * Central NFCISTA WhatsApp business number (country code + number, digits only).
 * Used by all storefront Order & inquiry CTAs. Replace here (or set
 * NEXT_PUBLIC_WHATSAPP_NUMBER) to update every storefront link in one place.
 */
const RAW_WHATSAPP_NUMBER =
  process.env.NEXT_PUBLIC_WHATSAPP_NUMBER || "919321526219";

export const NFCISTA_WHATSAPP_NUMBER =
  RAW_WHATSAPP_NUMBER.replace(/[^0-9]/g, "") || "919321526219";

/**
 * Builds a wa.me URL for NFCISTA's central business WhatsApp number.
 *
 * @param {string} [message]
 * @returns {string}
 */
export function buildNfcistaWhatsAppUrl(message) {
  const trimmed = typeof message === "string" ? message.trim() : "";
  if (!trimmed) {
    return `https://wa.me/${NFCISTA_WHATSAPP_NUMBER}`;
  }
  return `https://wa.me/${NFCISTA_WHATSAPP_NUMBER}?text=${encodeURIComponent(trimmed)}`;
}

/**
 * Builds a product-specific pre-filled WhatsApp Order URL for NFCISTA products.
 *
 * @param {string} productName
 * @param {string} [customMessage]
 * @returns {string}
 */
export function buildProductOrderWhatsAppUrl(productName, customMessage) {
  const fallbackMessage = productName
    ? `Hi NFCISTA, I'm interested in the ${productName}. Please share the details and pricing.`
    : "Hi NFCISTA, I would like to inquire about your NFC products.";
  return buildNfcistaWhatsAppUrl(customMessage || fallbackMessage);
}

/**
 * Resolves the trusted redirect URL for authentication flows (e.g. password recovery).
 * Security hardening: Strictly uses configured environment origins (production domain or
 * localhost for local dev). Request Host or X-Forwarded-Host headers are intentionally
 * NEVER used to prevent Host Header Poisoning attacks on password recovery links.
 *
 * @param {Request|string} [requestOrPath="/reset-password"] - Incoming request or path
 * @param {string} [maybePath="/reset-password"] - Destination path if request was passed first
 * @returns {string} Fully qualified trusted redirect URL
 */
export function getAuthRedirectUrl(requestOrPath, maybePath) {
  let path = "/reset-password";
  if (typeof requestOrPath === "string") {
    path = requestOrPath;
  } else if (typeof maybePath === "string") {
    path = maybePath;
  }
  const cleanPath = path.startsWith("/") ? path : `/${path}`;

  // 1. Explicit site URL from environment configuration takes highest precedence
  const explicitSiteUrl = process.env.NEXT_PUBLIC_SITE_URL || process.env.SITE_URL;
  if (explicitSiteUrl) {
    return `${explicitSiteUrl.replace(/\/+$/, "")}${cleanPath}`;
  }

  // 2. Local development environment explicitly resolves to localhost:3000
  if (process.env.NODE_ENV === "development") {
    return `${NFCISTA_DEV_URL}${cleanPath}`;
  }

  // 3. Production environment always strictly resolves to NFCISTA_BASE_URL
  // Note: Request Host / X-Forwarded-Host headers are NEVER read.
  return `${NFCISTA_BASE_URL}${cleanPath}`;
}
