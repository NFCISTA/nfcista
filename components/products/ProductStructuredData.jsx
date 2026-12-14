import {
  buildProductBreadcrumbStructuredData,
  buildProductStructuredData,
  serializeJsonLd,
} from "@/lib/seo";

/**
 * Server-rendered JSON-LD structured data for static NFCISTA product pages.
 * Emits one Product schema and one BreadcrumbList schema per product page.
 */
export default function ProductStructuredData({ product }) {
  const productSchema = buildProductStructuredData(product);
  const breadcrumbSchema = buildProductBreadcrumbStructuredData(product);

  if (!productSchema || !breadcrumbSchema) {
    return null;
  }

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: serializeJsonLd(productSchema) }}
      />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: serializeJsonLd(breadcrumbSchema) }}
      />
    </>
  );
}
