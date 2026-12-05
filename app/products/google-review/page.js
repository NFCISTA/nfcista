import { notFound } from "next/navigation";
import ProductPageTemplate from "@/components/products/ProductPageTemplate";
import { getProductBySlug } from "@/data/products";
import { buildPublicMetadata } from "@/lib/seo";

const product = getProductBySlug("google-review");

export const metadata = buildPublicMetadata({
  title: "Google Review NFC Card — NFCISTA",
  description:
    "Let customers tap and leave a Google review instantly. No app required. NFCISTA Google Review NFC Card — coming soon.",
  path: "/products/google-review",
  image: product?.image,
});

export default function GoogleReviewPage() {
  if (!product) {
    notFound();
  }

  return <ProductPageTemplate product={product} />;
}
