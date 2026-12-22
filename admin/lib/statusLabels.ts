// Human labels for the raw values the API sends (order, payment and delivery
// statuses, payment and delivery methods). The values themselves stay as they
// are for filters and requests; only what is shown changes ("en_préparation"
// → "En préparation").
const LABELS: Record<string, string> = {
  // Orders
  en_attente: "En attente",
  confirmée: "Confirmée",
  en_préparation: "En préparation",
  expédiée: "Expédiée",
  livrée: "Livrée",
  annulée: "Annulée",
  // Payments
  payé: "Payé",
  échoué: "Échoué",
  remboursé: "Remboursé",
  // Deliveries
  pris_en_charge: "Pris en charge",
  en_transit: "En transit",
  livré: "Livré",
  échec: "Échec",
  // Payment methods
  carte: "Carte bancaire",
  mobile_money: "Mobile Money",
  paypal: "PayPal",
  espèces: "Espèces",
  // Delivery methods
  livraison: "Livraison",
  retrait: "Retrait en boutique",
  // Payment attempts (Campay)
  SUCCESSFUL: "Réussi",
  PENDING: "En attente",
  FAILED: "Échoué",
};

/** "en_préparation" → "En préparation"; unknown values are tidied up too. */
export function statusLabel(value: string | null | undefined): string {
  if (!value) return "—";
  const known = LABELS[value];
  if (known) return known;
  const text = value.replace(/_/g, " ").trim();
  return text.charAt(0).toUpperCase() + text.slice(1);
}
