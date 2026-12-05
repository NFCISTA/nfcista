import { getPublicProducts } from "@/lib/products";
import { NFCISTA_BASE_URL } from "@/lib/siteConfig";

export const revalidate = 60;

const STATIC_PRODUCT_SLUGS = [
  "digital-business-card",
  "google-review",
  "instagram",
  "whatsapp",
];

/**
 * Generates the public XML sitemap containing only indexable marketing and
 * product catalog pages. Customer profiles, QR/NFC links, review pages,
 * legal drafts (/privacy, /terms), auth routes, and internal panels are excluded.
 */
export default async function sitemap() {
  const staticEntries = [
    {
      url: `${NFCISTA_BASE_URL}/`,
      changeFrequency: "weekly",
      priority: 1,
    },
    {
      url: `${NFCISTA_BASE_URL}/products`,
      changeFrequency: "weekly",
      priority: 0.9,
    },
    ...STATIC_PRODUCT_SLUGS.map((slug) => ({
      url: `${NFCISTA_BASE_URL}/products/${slug}`,
      changeFrequency: "weekly",
      priority: 0.8,
    })),
  ];

  const seenSlugs = new Set(STATIC_PRODUCT_SLUGS);
  const dynamicEntries = [];

  try {
    const dbProducts = await getPublicProducts();
    if (Array.isArray(dbProducts)) {
      for (const item of dbProducts) {
        const cleanSlug =
          typeof item?.slug === "string" ? item.slug.trim().toLowerCase() : "";
        if (!cleanSlug || !/^[a-z0-9-]+$/.test(cleanSlug) || seenSlugs.has(cleanSlug)) {
          continue;
        }
        seenSlugs.add(cleanSlug);
        const parsedDate = item.updated_at ? new Date(item.updated_at) : null;
        dynamicEntries.push({
          url: `${NFCISTA_BASE_URL}/products/${cleanSlug}`,
          ...(parsedDate && !Number.isNaN(parsedDate.getTime())
            ? { lastModified: parsedDate }
            : {}),
          changeFrequency: "weekly",
          priority: 0.8,
        });
      }
    }
  } catch {
    // Graceful fallback to static catalog URLs when Supabase is unavailable
  }

  return [...staticEntries, ...dynamicEntries];
}
