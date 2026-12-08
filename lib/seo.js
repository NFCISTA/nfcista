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
