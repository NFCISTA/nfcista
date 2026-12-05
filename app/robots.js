import { NFCISTA_BASE_URL } from "@/lib/siteConfig";

/**
 * Generates robots.txt crawl guidance for NFCISTA.
 * Intentionally keeps /p/, /r/, and /review/ crawlable so search engines
 * observe their Phase 1 noindex / X-Robots-Tag directives instead of indexing bare URLs.
 */
export default function robots() {
  return {
    rules: {
      userAgent: "*",
      allow: "/",
      disallow: ["/admin/", "/dashboard/", "/portal/", "/api/", "/dev/"],
    },
    sitemap: `${NFCISTA_BASE_URL}/sitemap.xml`,
  };
}
