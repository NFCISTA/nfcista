import { notFound } from "next/navigation";
import ProductPageTemplate from "@/components/products/ProductPageTemplate";
import ProductStructuredData from "@/components/products/ProductStructuredData";
import { getProductBySlug } from "@/data/products";
import { buildPublicMetadata } from "@/lib/seo";

const product = getProductBySlug("instagram");

export const metadata = buildPublicMetadata({
  title: "Instagram NFC Card to Grow Business Followers — NFCISTA",
  description:
    "Turn in-person visits into followers with the NFCISTA Instagram NFC Card. Tap to open your profile with QR backup, no handle typing. Enquire to order.",
  path: "/products/instagram",
  image: product?.image,
  imageWidth: 512,
  imageHeight: 512,
});

export default function InstagramPage() {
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
