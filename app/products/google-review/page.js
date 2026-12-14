import { notFound } from "next/navigation";
import ProductPageTemplate from "@/components/products/ProductPageTemplate";
import ProductStructuredData from "@/components/products/ProductStructuredData";
import { getProductBySlug } from "@/data/products";
import { buildPublicMetadata } from "@/lib/seo";

const product = getProductBySlug("google-review");

export const metadata = buildPublicMetadata({
  title: "Google Review NFC Card & Stand for Businesses — NFCISTA",
  description:
    "Help customers leave a Google review in one tap with the NFCISTA Google Review NFC Card & Stand. Includes QR backup, no app needed. Enquire to order.",
  path: "/products/google-review",
  image: product?.image,
  imageWidth: 512,
  imageHeight: 512,
});

export default function GoogleReviewPage() {
  if (!product) {
    notFound();
  }

  return (
    <>
      <ProductStructuredData product={product} />
      <ProductPageTemplate product={product} />
    </>
  );
}
