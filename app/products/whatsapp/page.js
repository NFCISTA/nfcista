import { notFound } from "next/navigation";
import ProductPageTemplate from "@/components/products/ProductPageTemplate";
import { getProductBySlug } from "@/data/products";
import { buildPublicMetadata } from "@/lib/seo";

const product = getProductBySlug("whatsapp");

export const metadata = buildPublicMetadata({
  title: "WhatsApp NFC Card — NFCISTA",
  description:
    "Let customers tap and open a WhatsApp chat with your business instantly. No number-saving required. NFCISTA WhatsApp NFC Card — coming soon.",
  path: "/products/whatsapp",
  image: product?.image,
});

export default function WhatsAppPage() {
  if (!product) {
    notFound();
  }

  return <ProductPageTemplate product={product} />;
}
