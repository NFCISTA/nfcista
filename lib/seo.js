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
 * Resolves a site-relative path or HTTPS URL against NFCISTA_BASE_URL.
 */
function toAbsolutePublicUrl(pathOrUrl) {
  if (typeof pathOrUrl !== "string") return undefined;
  const trimmed = pathOrUrl.trim();
  if (!trimmed) return undefined;
  if (trimmed.startsWith("https://")) return trimmed;
  if (trimmed.startsWith("/") && !trimmed.startsWith("//")) {
    return `${NFCISTA_BASE_URL}${trimmed}`;
  }
  return undefined;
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
 * Builds factual Schema.org Product JSON-LD for a static NFCISTA product page.
 * Intentionally omits Offer/price/availability/rating fields because pricing is enquiry-based.
 */
export function buildProductStructuredData(product) {
  if (!product?.slug || !product?.name) return null;

  const url = `${NFCISTA_BASE_URL}/products/${product.slug}`;
  const imageUrl = toAbsolutePublicUrl(product.image);
  const description = product.description || product.tagline || product.shortDescription;

  return {
    "@context": "https://schema.org",
    "@type": "Product",
    name: product.name,
    ...(description ? { description } : {}),
    ...(imageUrl ? { image: imageUrl } : {}),
    brand: {
      "@type": "Brand",
      name: "NFCISTA",
    },
    url,
  };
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
