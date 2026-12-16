import { NFCISTA_BASE_URL } from "./siteConfig.js";

/**
 * Builds canonical, Open Graph, and Twitter metadata for an indexable public route.
 * Keeps canonicals and og:url strictly self-referencing to prevent root inheritance.
 */
export function buildPublicMetadata({
  title,
  description,
  path = "/",
  image,
  imageWidth,
  imageHeight,
}) {
  const normalizedPath = path.startsWith("/") ? path : `/${path}`;
  const trimmedPath =
    normalizedPath === "/" ? "/" : normalizedPath.replace(/\/+$/, "");
  const canonicalUrl =
    trimmedPath === "/"
      ? `${NFCISTA_BASE_URL}/`
      : `${NFCISTA_BASE_URL}${trimmedPath}`;

  const hasValidDimensions =
    Number.isInteger(imageWidth) &&
    imageWidth > 0 &&
    Number.isInteger(imageHeight) &&
    imageHeight > 0;

  const images = image
    ? [
        {
          url: image,
          alt: title,
          ...(hasValidDimensions
            ? { width: imageWidth, height: imageHeight }
            : {}),
        },
      ]
    : undefined;

  return {
    title,
    description,
    alternates: {
      canonical: canonicalUrl,
    },
    openGraph: {
      title,
      description,
      url: canonicalUrl,
      siteName: "NFCISTA",
      locale: "en_US",
      type: "website",
      ...(images ? { images } : {}),
    },
    twitter: {
      card: "summary_large_image",
      title,
      description,
      ...(image ? { images: [image] } : {}),
    },
  };
}

/**
 * Safely serializes a JSON-LD object for inline <script> rendering,
 * escaping HTML-significant characters to prevent script injection.
 */
export function serializeJsonLd(data) {
  return JSON.stringify(data)
    .replace(/</g, "\\u003c")
    .replace(/>/g, "\\u003e")
    .replace(/&/g, "\\u0026")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
}

/**
 * Builds Schema.org BreadcrumbList JSON-LD matching the visible product-page breadcrumbs.
 */
export function buildProductBreadcrumbStructuredData(product) {
  if (!product?.slug || !product?.name) return null;

  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: [
      {
        "@type": "ListItem",
        position: 1,
        name: "Home",
        item: `${NFCISTA_BASE_URL}/`,
      },
      {
        "@type": "ListItem",
        position: 2,
        name: "Products",
        item: `${NFCISTA_BASE_URL}/products`,
      },
      {
        "@type": "ListItem",
        position: 3,
        name: product.name,
        item: `${NFCISTA_BASE_URL}/products/${product.slug}`,
      },
    ],
  };
}
