import { confirmDialog } from "@/lib/confirmDialog";

// Order and delivery statuses that are hard to undo: picking one by mistake in
// a dropdown (one stray click) cancels or closes an order for real, so the
// admin has to confirm first. Other statuses change straight away.
const ORDER_MESSAGES: Record<string, (reference: string) => string> = {
  annulée: (ref) =>
    `Annuler la commande ${ref} ?\n\nUne commande annulée ne doit plus être préparée ni livrée.`,
  livrée: (ref) =>
    `Marquer la commande ${ref} comme livrée ?\n\nÀ faire seulement une fois le colis remis au client.`,
};

const DELIVERY_MESSAGES: Record<string, (reference: string) => string> = {
  livré: (ref) =>
    `Marquer la livraison de la commande ${ref} comme livrée ?\n\nÀ faire seulement une fois le colis remis au client.`,
  échec: (ref) => `Marquer la livraison de la commande ${ref} comme échouée ?`,
};

async function ask(message: string | undefined): Promise<boolean> {
  return message ? confirmDialog(message) : true;
}

export function confirmOrderStatusChange(reference: string, status: string): Promise<boolean> {
  return ask(ORDER_MESSAGES[status]?.(reference));
}

export function confirmDeliveryStatusChange(reference: string, status: string): Promise<boolean> {
  return ask(DELIVERY_MESSAGES[status]?.(reference));
}
