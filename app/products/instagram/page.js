import { notFound } from "next/navigation";
import ProductPageTemplate from "@/components/products/ProductPageTemplate";
import { getProductBySlug } from "@/data/products";
import { buildPublicMetadata } from "@/lib/seo";

const product = getProductBySlug("instagram");

export const metadata = buildPublicMetadata({
  title: "Instagram NFC Card — NFCISTA",
  description:
    "Let customers tap and open your Instagram profile instantly. No typing, no searching. NFCISTA Instagram NFC Card — coming soon.",
  path: "/products/instagram",
  image: product?.image,
});

export default function InstagramPage() {
  if (!product) {
    notFound();
  }

  return <ProductPageTemplate product={product} />;
}
