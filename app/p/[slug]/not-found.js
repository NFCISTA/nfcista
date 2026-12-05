import Link from "next/link";
import Icon from "@/components/ui/Icon";
import NfcistaLogo from "@/components/ui/NfcistaLogo";

export const metadata = {
  title: "Profile Not Found | NFCISTA",
  description: "The requested digital business card is not available.",
  robots: { index: false, follow: false },
};

export default function ProfileNotFound() {
  return (
    <main className="min-h-screen bg-canvas flex items-center justify-center p-4 antialiased">
      <div className="w-full max-w-[390px] bg-surface-base rounded-2xl p-8 text-center border border-border-hairline shadow-card">
        <div className="mb-6 flex items-center justify-center gap-2">
          <div className="w-7 h-7 rounded-lg bg-surface-elevated border border-border-hairline flex items-center justify-center overflow-hidden shadow-2xs">
            <NfcistaLogo size={18} />
          </div>
          <span className="text-sm font-bold tracking-wider text-text-primary">
            NFCISTA
          </span>
        </div>
        <div className="w-14 h-14 rounded-xl bg-surface-subtle border border-border-hairline flex items-center justify-center mx-auto mb-4 text-text-muted">
          <Icon name="person" size={26} strokeWidth={1.5} />
        </div>
        <h1 className="text-lg font-bold text-text-primary">Profile Unavailable</h1>
        <p className="text-xs text-text-secondary mt-1.5 leading-relaxed">
          This digital business card is currently inactive or does not exist.
        </p>
        <div className="mt-6 pt-5 border-t border-border-hairline">
          <Link
            href="/"
            className="inline-flex items-center justify-center gap-2 w-full py-2.5 px-4 rounded-lg bg-accent-primary hover:bg-accent-hover text-white text-xs font-semibold shadow-btn-primary transition-colors"
          >
            <span>Visit NFCISTA</span>
            <Icon name="arrow_forward" size={14} strokeWidth={2} />
          </Link>
        </div>
      </div>
    </main>
  );
}
