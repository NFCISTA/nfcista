import { notFound } from "next/navigation";
import ProductPageTemplate from "@/components/products/ProductPageTemplate";
import ProductStructuredData from "@/components/products/ProductStructuredData";
import { getProductBySlug } from "@/data/products";
import { buildPublicMetadata } from "@/lib/seo";

const product = getProductBySlug("digital-business-card");

export const metadata = buildPublicMetadata({
  title: "NFC Digital Business Card for Instant Sharing — NFCISTA",
  description:
    "Share your contact details and social links in one tap with an updatable NFC Digital Business Card from NFCISTA. No app required. Enquire to order.",
  path: "/products/digital-business-card",
  image: product?.image,
  imageWidth: 512,
  imageHeight: 512,
});

export default function DigitalBusinessCardPage() {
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
