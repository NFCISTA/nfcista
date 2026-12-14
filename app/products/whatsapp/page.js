import { notFound } from "next/navigation";
import ProductPageTemplate from "@/components/products/ProductPageTemplate";
import ProductStructuredData from "@/components/products/ProductStructuredData";
import { getProductBySlug } from "@/data/products";
import { buildPublicMetadata } from "@/lib/seo";

const product = getProductBySlug("whatsapp");

export const metadata = buildPublicMetadata({
  title: "WhatsApp NFC Card for Instant Customer Chats — NFCISTA",
  description:
    "Let customers open a pre-filled WhatsApp chat with your business in one tap. No number-saving required, QR backup included. Enquire to order from NFCISTA.",
  path: "/products/whatsapp",
  image: product?.image,
  imageWidth: 512,
  imageHeight: 512,
});

export default function WhatsAppPage() {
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
