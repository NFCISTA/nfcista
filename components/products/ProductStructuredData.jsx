import {
  buildProductBreadcrumbStructuredData,
  serializeJsonLd,
} from "@/lib/seo";

/**
 * Server-rendered JSON-LD structured data for static NFCISTA product pages.
 * Emits only valid BreadcrumbList schema; Product schema is intentionally omitted
 * because NFCISTA pricing and enquiries are handled off-page via WhatsApp.
 */
export default function ProductStructuredData({ product }) {
  const breadcrumbSchema = buildProductBreadcrumbStructuredData(product);

  if (!breadcrumbSchema) {
    return null;
  }

  return (
    <script
      type="application/ld+json"
      dangerouslySetInnerHTML={{ __html: serializeJsonLd(breadcrumbSchema) }}
    />
  );
}
