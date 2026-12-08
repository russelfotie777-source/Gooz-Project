import type { Metadata } from "next";
import { CheckoutProvider } from "@/components/Checkout/CheckoutContext";
import CheckoutDesktopPage from "@/components/Checkout/CheckoutDesktopPage";
import { NOINDEX } from "@/lib/seo";

export const metadata: Metadata = { robots: NOINDEX };

// Figma desktop node 1669:2379 / 1679:3412 / 1680:3770 — single accordion
// page (unlike the 4 separate mobile routes under app/checkout/(steps)/).
// CheckoutProvider fetches the real cart itself (client-side, needs the
// localStorage token), so this shell needs no server data fetching.
//
// ?commande=<reference> is the confirmation of the order just placed (set
// by CheckoutDesktopPage right after placing it): in the URL, so a refresh
// keeps showing it — while plain /checkout always shows the checkout itself.
export default async function Page({ searchParams }: { searchParams: Promise<{ commande?: string | string[] }> }) {
  const { commande } = await searchParams;
  const confirmedReference = typeof commande === "string" && commande !== "" ? commande : null;

  return (
    <CheckoutProvider>
      <CheckoutDesktopPage confirmedReference={confirmedReference} />
    </CheckoutProvider>
  );
}
