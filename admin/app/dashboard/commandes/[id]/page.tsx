"use client";

import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import { ChevronRight, Loader2, RefreshCw, Truck } from "lucide-react";
import { apiFetch, ApiError } from "@/lib/api";
import { PageSkeleton } from "@/components/skeleton";
import { statusLabel } from "@/lib/statusLabels";
import { confirmDeliveryStatusChange, confirmOrderStatusChange } from "@/lib/confirmStatusChange";
import { formatDate as formatDateTime, formatXAF } from "@/lib/format";

type OrderItem = {
  id: number;
  product: { id: number; name: string } | null;
  variant: { id: number; display_name: string | null; barcode: string | null } | null;
  quantity: number;
  unit_price: number;
  line_total: number;
};

type DeliveryBoy = { id: number; name: string; phone: string };

type Delivery = {
  id: number;
  delivery_boy: DeliveryBoy | null;
  delivery_status: string;
  tracking_code: string | null;
  created_at: string;
  shipped_at: string | null;
  out_for_delivery_at: string | null;
  delivered_at: string | null;
  failed_at: string | null;
};

type PaymentAttempt = {
  id: number;
  provider: string;
  status: string;
  provider_status: string | null;
  transaction_reference: string | null;
  merchant_reference: string | null;
  created_at: string;
  updated_at: string;
};

type Payment = {
  amount: number;
  payment_method: string;
  payment_status: string;
  transaction_reference: string | null;
  provider?: string | null;
  payment_phone?: string | null;
  /** Every transaction started with an aggregator (loaded by the admin only). */
  attempts?: PaymentAttempt[];
};

type Order = {
  id: number;
  order_reference: string;
  status: string;
  total_amount: number;
  discount_amount: number;
  delivery_fees: number;
  delivery_method: string;
  coupon_code: string | null;
  shipping_address: string | null;
  shipping_latitude: number | string | null;
  shipping_longitude: number | string | null;
  delivery_note: string | null;
  shipping_phone: string;
  warehouse: { id: number; name: string } | null;
  user: { id: number; name: string; phone: string } | null;
  items: OrderItem[];
  payment: Payment | null;
  delivery: Delivery | null;
  created_at: string;
  updated_at: string;
};

const STATUSES = ["en_attente", "confirmée", "en_préparation", "expédiée", "livrée", "annulée"];

// Refused by the backend for an online order whose payment isn't confirmed
// (Admin\OrderController::FULFILMENT_STATUSES) — disabled here up front.
const FULFILMENT_STATUSES = ["confirmée", "en_préparation", "expédiée", "livrée"];
const ONLINE_METHODS = ["mobile_money", "carte"];

const PROVIDER_LABELS: Record<string, string> = {
  enkap: "Maviance (Enkap)",
  campay: "Campay",
};

const STATUS_STYLES: Record<string, string> = {
  en_attente: "bg-amber-500/10 text-amber-400",
  confirmée: "bg-brand-blue/10 text-brand-blue",
  en_préparation: "bg-violet-500/10 text-violet-400",
  expédiée: "bg-sky-500/10 text-sky-400",
  livrée: "bg-emerald-500/10 text-emerald-400",
  annulée: "bg-red-500/10 text-red-400",
};

const PAYMENT_STYLES: Record<string, string> = {
  payé: "bg-emerald-500/10 text-emerald-400",
  en_attente: "bg-amber-500/10 text-amber-400",
  échoué: "bg-red-500/10 text-red-400",
  remboursé: "bg-white/5 text-white/50",
};

const DELIVERY_STATUSES = ["en_attente", "pris_en_charge", "en_transit", "livré", "échec"];

const DELIVERY_STATUS_STYLES: Record<string, string> = {
  en_attente: "bg-amber-500/10 text-amber-400",
  pris_en_charge: "bg-brand-blue/10 text-brand-blue",
  en_transit: "bg-sky-500/10 text-sky-400",
  livré: "bg-emerald-500/10 text-emerald-400",
  échec: "bg-red-500/10 text-red-400",
};

function formatDate(iso: string): string {
  return formatDateTime(iso, { dateStyle: "long", timeStyle: "short" });
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="mb-6 rounded-2xl border border-white/5 bg-white/[0.03] p-6">
      <h2 className="mb-5 text-sm font-semibold text-white/70">{title}</h2>
      {children}
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <p className="text-xs text-white/40">{label}</p>
      <div className="mt-1 text-sm text-white">{children}</div>
    </div>
  );
}

export default function OrderDetailPage() {
  const params = useParams<{ id: string }>();
  const orderId = Number(params.id);

  const [order, setOrder] = useState<Order | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [statusSaving, setStatusSaving] = useState(false);
  const [deliveryBoys, setDeliveryBoys] = useState<DeliveryBoy[]>([]);
  const [assigning, setAssigning] = useState(false);
  const [selectedDeliveryBoy, setSelectedDeliveryBoy] = useState("");
  const [deliveryStatusSaving, setDeliveryStatusSaving] = useState(false);
  const [rechecking, setRechecking] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  function load() {
    apiFetch<{ data: Order }>(`/admin/orders/${orderId}`)
      .then((res) => setOrder(res.data))
      .catch(() => setError("Impossible de charger cette commande."));
  }

  useEffect(() => {
    load();
    apiFetch<{ data: DeliveryBoy[] }>("/admin/users?role=delivery")
      .then((res) => setDeliveryBoys(res.data))
      .catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [orderId]);

  // Re-reads the payment's status from its aggregator — never starts a new
  // payment (Admin\OrderController::refreshPayment).
  async function recheckPayment() {
    if (!order) return;
    setRechecking(true);
    setError(null);
    setNotice(null);
    try {
      const res = await apiFetch<{ data: Order }>(`/admin/orders/${order.id}/payment/refresh`, { method: "POST" });
      setOrder(res.data);
      setNotice(
        res.data.payment?.payment_status === "payé"
          ? "Paiement confirmé par l'agrégateur."
          : `Statut revérifié auprès de l'agrégateur : ${res.data.payment?.payment_status ?? "—"}.`
      );
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Impossible de revérifier le paiement.");
    } finally {
      setRechecking(false);
    }
  }

  async function handleStatusChange(status: string) {
    if (!order) return;
    if (!(await confirmOrderStatusChange(order.order_reference, status))) return;
    setError(null);
    setNotice(null);
    setStatusSaving(true);
    try {
      await apiFetch(`/admin/orders/${order.id}/status`, { method: "PATCH", body: JSON.stringify({ status }) });
      // Reloaded, not patched locally: a cancellation also changes the
      // payment (unpaid → failed) on the server side.
      load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Échec de la mise à jour du statut.");
    } finally {
      setStatusSaving(false);
    }
  }

  async function handleDeliveryStatusChange(status: string) {
    if (!order?.delivery) return;
    if (!(await confirmDeliveryStatusChange(order.order_reference, status))) return;
    setDeliveryStatusSaving(true);
    try {
      await apiFetch(`/deliveries/${order.delivery.id}/status`, {
        method: "PATCH",
        body: JSON.stringify({ delivery_status: status }),
      });
      load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Échec de la mise à jour du statut de livraison.");
    } finally {
      setDeliveryStatusSaving(false);
    }
  }

  async function assignDelivery() {
    if (!order || !selectedDeliveryBoy) return;
    setAssigning(true);
    try {
      await apiFetch(`/admin/orders/${order.id}/delivery`, {
        method: "POST",
        body: JSON.stringify({ delivery_boy_id: Number(selectedDeliveryBoy) }),
      });
      load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Échec de l'assignation du livreur.");
    } finally {
      setAssigning(false);
    }
  }

  if (!order) {
    return (
      <div className="text-white">
        {error ? <p className="text-red-300">{error}</p> : <PageSkeleton />}
      </div>
    );
  }

  const subtotal = Number(order.total_amount) + Number(order.discount_amount) - Number(order.delivery_fees);
  const isOnlinePayment = Boolean(order.payment && ONLINE_METHODS.includes(order.payment.payment_method));
  const awaitsOnlinePayment = isOnlinePayment && order.payment?.payment_status !== "payé";

  return (
    <div className="text-white">
      <div className="mb-4 flex items-center gap-1.5 text-xs text-white/40">
        <Link href="/dashboard/commandes" className="hover:text-white/70">
          Commandes
        </Link>
        <ChevronRight className="h-3 w-3" />
        <span>{order.order_reference}</span>
      </div>

      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold">Commande {order.order_reference}</h1>
        <select
          value={order.status}
          disabled={statusSaving}
          onChange={(e) => handleStatusChange(e.target.value)}
          className={`rounded-full border-0 px-3 py-1.5 text-sm font-medium outline-none ${
            STATUS_STYLES[order.status] ?? "bg-white/5 text-white/60"
          }`}
        >
          {STATUSES.map((s) => {
            const blocked = awaitsOnlinePayment && FULFILMENT_STATUSES.includes(s) && s !== order.status;
            return (
              <option key={s} value={s} disabled={blocked} className="bg-[#12141c] text-white">
                {blocked ? `${statusLabel(s)} (paiement requis)` : statusLabel(s)}
              </option>
            );
          })}
        </select>
      </div>

      {awaitsOnlinePayment && order.status !== "annulée" && (
        <p className="mb-4 rounded-lg border border-amber-500/20 bg-amber-500/10 px-4 py-3 text-sm text-amber-200">
          Paiement en ligne non confirmé ({statusLabel(order.payment?.payment_status)}) : la commande ne peut pas être préparée,
          expédiée ni confiée à un livreur. Revérifiez le paiement ci-dessous, ou proposez au client de repasser
          commande en espèces.
        </p>
      )}

      {notice && (
        <p className="mb-4 rounded-lg border border-emerald-500/20 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-300">
          {notice}
        </p>
      )}

      {error && (
        <p className="mb-4 rounded-lg border border-red-500/20 bg-red-500/10 px-4 py-3 text-sm text-red-300">
          {error}
        </p>
      )}

      <Section title="Aperçu">
        <div className="grid grid-cols-1 gap-5 sm:grid-cols-3">
          <Field label="Client">{order.user ? order.user.name : "—"}</Field>
          <Field label="Téléphone">{order.shipping_phone}</Field>
          <Field label="Mode">
            <span>{statusLabel(order.delivery_method)}</span>
          </Field>
          <Field label="Adresse de livraison">
            {order.shipping_address ?? "Retrait en entrepôt"}
            {/* The exact point the shopper chose (their GPS position, or
                their quartier's centre) — what the delivery fee was computed
                from, and where the courier should go. */}
            {order.delivery_method === "livraison" &&
              order.shipping_latitude != null &&
              order.shipping_longitude != null && (
                <a
                  href={`https://www.google.com/maps/search/?api=1&query=${order.shipping_latitude},${order.shipping_longitude}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="mt-1 block text-xs text-brand-orange hover:underline"
                >
                  Voir sur Google Maps
                </a>
              )}
          </Field>
          <Field label="Instructions pour le livreur">{order.delivery_note ?? "—"}</Field>
          <Field label="Entrepôt">{order.warehouse?.name ?? "—"}</Field>
          <Field label="Code promo">{order.coupon_code ?? "Non disponible"}</Field>
        </div>
      </Section>

      <Section title="Détails financiers">
        <div className="grid grid-cols-1 gap-5 sm:grid-cols-3">
          <Field label="Sous-total">{formatXAF(subtotal)}</Field>
          <Field label="Remise">{formatXAF(order.discount_amount)}</Field>
          <Field label="Livraison">{formatXAF(order.delivery_fees)}</Field>
          <Field label="Total général">
            <span className="font-semibold text-brand-orange">{formatXAF(order.total_amount)}</span>
          </Field>
          <Field label="Devise">XAF</Field>
        </div>
      </Section>

      <Section title="Articles de la commande">
        <div className="overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead>
            <tr className="border-b border-white/5 text-xs uppercase tracking-wide text-white/30">
              <th className="pb-3 font-medium">Produit</th>
              <th className="pb-3 font-medium">SKU</th>
              <th className="pb-3 font-medium">Quantité</th>
              <th className="pb-3 font-medium">Prix unitaire</th>
              <th className="pb-3 text-right font-medium">Total ligne</th>
            </tr>
          </thead>
          <tbody>
            {order.items.map((item) => (
              <tr key={item.id} className="border-b border-white/5 last:border-0">
                <td className="py-2.5">
                  <p className="text-white">{item.product?.name ?? "—"}</p>
                  {item.variant?.display_name && (
                    <p className="text-xs text-white/40">{item.variant.display_name}</p>
                  )}
                </td>
                <td className="py-2.5 text-white/50">{item.variant?.barcode ?? "—"}</td>
                <td className="py-2.5 text-white/60">{item.quantity}</td>
                <td className="py-2.5 text-white/60">{formatXAF(item.unit_price)}</td>
                <td className="py-2.5 text-right font-medium text-white">{formatXAF(item.line_total)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        </div>
      </Section>

      <Section title="Livraison">
        {order.delivery_method === "retrait" ? (
          <p className="text-sm text-white/30">Retrait en entrepôt — pas de livreur à assigner.</p>
        ) : (
          <div className="grid grid-cols-1 gap-5 sm:grid-cols-3">
            <Field label="Statut de livraison">
              {order.delivery ? (
                <select
                  value={order.delivery.delivery_status}
                  disabled={deliveryStatusSaving}
                  onChange={(e) => handleDeliveryStatusChange(e.target.value)}
                  className={`rounded-full border-0 px-2.5 py-1 text-xs font-medium outline-none ${
                    DELIVERY_STATUS_STYLES[order.delivery.delivery_status] ?? "bg-white/5 text-white/60"
                  }`}
                >
                  {DELIVERY_STATUSES.map((s) => (
                    <option key={s} value={s} className="bg-[#12141c] text-white">
                      {statusLabel(s)}
                    </option>
                  ))}
                </select>
              ) : (
                "Non assignée"
              )}
            </Field>
            <Field label="Livreur">{order.delivery?.delivery_boy?.name ?? "Non assigné"}</Field>
            <Field label="Code de suivi">{order.delivery?.tracking_code ?? "—"}</Field>

            <div className="sm:col-span-3">
              <label className="mb-1.5 block text-xs text-white/40">
                {order.delivery ? "Réassigner un livreur" : "Assigner un livreur"}
              </label>
              <div className="flex gap-2">
                <select
                  value={selectedDeliveryBoy}
                  onChange={(e) => setSelectedDeliveryBoy(e.target.value)}
                  className="flex-1 rounded-lg border border-white/10 bg-white/5 px-3 py-2 text-sm text-white outline-none focus:border-brand-orange/60"
                >
                  <option value="" className="bg-[#12141c]">
                    Sélectionnez un livreur
                  </option>
                  {deliveryBoys.map((d) => (
                    <option key={d.id} value={d.id} className="bg-[#12141c]">
                      {d.name} · {d.phone}
                    </option>
                  ))}
                </select>
                <button
                  onClick={assignDelivery}
                  disabled={!selectedDeliveryBoy || assigning}
                  className="flex items-center gap-1.5 rounded-lg bg-gradient-to-r from-brand-orange to-brand-orange-dark px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
                >
                  <Truck className="h-4 w-4" />
                  {assigning ? "..." : "Assigner"}
                </button>
              </div>
            </div>

            {order.delivery && (
              <div className="sm:col-span-3">
                <p className="mb-3 text-xs text-white/40">Chronologie</p>
                <div className="grid grid-cols-1 gap-5 sm:grid-cols-4">
                  <Field label="Assignée le">{formatDate(order.delivery.created_at)}</Field>
                  <Field label="Expédiée le">
                    {order.delivery.shipped_at ? formatDate(order.delivery.shipped_at) : "—"}
                  </Field>
                  <Field label="Mise en livraison le">
                    {order.delivery.out_for_delivery_at ? formatDate(order.delivery.out_for_delivery_at) : "—"}
                  </Field>
                  <Field label="Livrée le">
                    {order.delivery.delivered_at ? formatDate(order.delivery.delivered_at) : "—"}
                  </Field>
                </div>
              </div>
            )}
          </div>
        )}
      </Section>

      <Section title="Paiement">
        {order.payment ? (
          <div className="grid grid-cols-1 gap-5 sm:grid-cols-3">
            <Field label="Montant">{formatXAF(order.payment.amount)}</Field>
            <Field label="Méthode">
              <span className="capitalize">{order.payment.payment_method.replace("_", " ")}</span>
            </Field>
            <Field label="Statut">
              <span
                className={`rounded-full px-2.5 py-1 text-xs font-medium ${
                  PAYMENT_STYLES[order.payment.payment_status] ?? "bg-white/5 text-white/50"
                }`}
              >
                {statusLabel(order.payment.payment_status)}
              </span>
            </Field>
            <Field label="Référence transaction">{order.payment.transaction_reference ?? "—"}</Field>
            {isOnlinePayment && (
              <>
                <Field label="Agrégateur">
                  {order.payment.provider ? (PROVIDER_LABELS[order.payment.provider] ?? order.payment.provider) : "—"}
                </Field>
                <Field label="Numéro débité">{order.payment.payment_phone ?? "—"}</Field>
                <div className="flex items-end">
                  <button
                    onClick={recheckPayment}
                    disabled={rechecking}
                    className="flex items-center gap-2 rounded-lg border border-white/10 px-3.5 py-2 text-sm text-white/70 hover:bg-white/5 hover:text-white disabled:opacity-40"
                  >
                    {rechecking ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
                    Revérifier le paiement
                  </button>
                </div>
              </>
            )}
          </div>
        ) : (
          <p className="text-sm text-white/30">Aucun paiement enregistré.</p>
        )}

        {/* Every transaction started (first try and retries): money can arrive for any of them. */}
        {order.payment?.attempts && order.payment.attempts.length > 0 && (
          <div className="mt-6">
            <p className="mb-2 text-xs text-white/40">Tentatives de paiement</p>
            <div className="overflow-x-auto">
              <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="text-white/40">
                  <tr>
                    <th className="py-2 pr-4 font-medium">Date</th>
                    <th className="py-2 pr-4 font-medium">Agrégateur</th>
                    <th className="py-2 pr-4 font-medium">Statut</th>
                    <th className="py-2 pr-4 font-medium">Statut agrégateur</th>
                    <th className="py-2 font-medium">Référence</th>
                  </tr>
                </thead>
                <tbody className="text-white/80">
                  {order.payment.attempts.map((attempt) => (
                    <tr key={attempt.id} className="border-t border-white/5">
                      <td className="py-2 pr-4">{formatDate(attempt.created_at)}</td>
                      <td className="py-2 pr-4">{PROVIDER_LABELS[attempt.provider] ?? attempt.provider}</td>
                      <td className="py-2 pr-4">
                        <span
                          className={`rounded-full px-2 py-0.5 ${PAYMENT_STYLES[attempt.status] ?? "bg-white/5 text-white/50"}`}
                        >
                          {statusLabel(attempt.status)}
                        </span>
                      </td>
                      <td className="py-2 pr-4 font-mono">{attempt.provider_status ?? "—"}</td>
                      <td className="py-2 font-mono">{attempt.transaction_reference ?? attempt.merchant_reference ?? "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              </div>
            </div>
          </div>
        )}
      </Section>

      <Section title="Workflow">
        <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
          <Field label="Créée le">{formatDate(order.created_at)}</Field>
          <Field label="Mise à jour le">{formatDate(order.updated_at)}</Field>
        </div>
      </Section>
    </div>
  );
}
