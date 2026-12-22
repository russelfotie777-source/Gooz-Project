"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { CheckCircle2, ChevronLeft, ChevronRight, CircleAlert, Loader2 } from "lucide-react";
import { apiFetch, ApiError } from "@/lib/api";
import { PageSkeleton } from "@/components/skeleton";
import { statusLabel } from "@/lib/statusLabels";
import { formatDate, formatXAF } from "@/lib/format";

// Admin "Incidents de paiement": money that needs a refund — a shopper
// charged twice, money received for an order already cancelled, an order
// cancelled after being paid. Recorded by the payment flow itself (see the
// backend's PaymentIncident) and listed here until someone marks it handled,
// with a note of what was done. Backed by Admin\PaymentIncidentController.

type Incident = {
  id: number;
  type: string;
  type_label: string;
  amount: string;
  details: Record<string, unknown> | null;
  order: {
    id: number;
    order_reference: string;
    status: string;
    client_name: string | null;
    client_phone: string | null;
  } | null;
  payment: {
    provider: string | null;
    payment_method: string;
    payment_status: string;
    payment_phone: string | null;
    transaction_reference: string | null;
  } | null;
  created_at: string;
  resolved_at: string | null;
  resolved_by: string | null;
  resolution_note: string | null;
};

type IncidentPage = {
  data: Incident[];
  meta: { current_page: number; last_page: number; per_page: number; total: number; open_count: number };
};

type Tab = "open" | "resolved";

const PROVIDER_LABELS: Record<string, string> = {
  enkap: "Maviance (Enkap)",
  campay: "Campay",
};

const METHOD_LABELS: Record<string, string> = {
  mobile_money: "Mobile Money",
  carte: "Carte bancaire",
};

/** References of every collected attempt, for a "charged twice" incident. */
function paidAttempts(incident: Incident): { provider: string; transaction_reference: string }[] {
  const attempts = incident.details?.paid_attempts;
  return Array.isArray(attempts) ? (attempts as { provider: string; transaction_reference: string }[]) : [];
}

export default function PaymentIncidentsPage() {
  const [tab, setTab] = useState<Tab>("open");
  const [page, setPage] = useState(1);
  const [result, setResult] = useState<IncidentPage | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [resolvingId, setResolvingId] = useState<number | null>(null);
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);
  const [noteError, setNoteError] = useState<string | null>(null);

  function load(targetTab: Tab, targetPage: number) {
    setLoading(true);
    setError(null);
    apiFetch<IncidentPage>(`/admin/payment-incidents?status=${targetTab}&page=${targetPage}`)
      .then(setResult)
      .catch(() => setError("Impossible de charger les incidents de paiement."))
      .finally(() => setLoading(false));
  }

  useEffect(() => {
    load(tab, page);
  }, [tab, page]);

  function switchTab(next: Tab) {
    if (next === tab) return;
    setResolvingId(null);
    setPage(1);
    setTab(next);
  }

  function startResolving(incident: Incident) {
    setResolvingId(incident.id);
    setNote("");
    setNoteError(null);
  }

  async function resolve(incident: Incident) {
    if (note.trim().length < 3) {
      setNoteError("Indiquez ce qui a été fait (ex. « Remboursé par Campay le 03/12, réf. … »).");
      return;
    }
    setSaving(true);
    setNoteError(null);
    try {
      await apiFetch(`/admin/payment-incidents/${incident.id}/resolve`, {
        method: "PATCH",
        body: JSON.stringify({ resolution_note: note.trim() }),
      });
      setResolvingId(null);
      load(tab, page);
    } catch (err) {
      setNoteError(
        err instanceof ApiError ? (Object.values(err.errors ?? {})[0]?.[0] ?? err.message) : "Échec de l'enregistrement."
      );
    } finally {
      setSaving(false);
    }
  }

  const openCount = result?.meta.open_count ?? 0;

  return (
    <div className="text-white">
      <div className="mb-4 flex items-center gap-1.5 text-xs text-white/40">
        <span>Ventes & transactions</span>
        <ChevronRight className="h-3 w-3" />
        <span>Incidents de paiement</span>
      </div>

      <div className="mb-6">
        <h1 className="text-2xl font-bold">Incidents de paiement</h1>
        <p className="mt-1 max-w-3xl text-sm text-white/40">
          Paiements qui demandent une action, en pratique un remboursement : client débité deux fois, argent reçu
          pour une commande déjà annulée, commande annulée après paiement. Remboursez depuis le tableau de bord de
          l&apos;agrégateur, puis marquez l&apos;incident comme traité en notant ce qui a été fait.
        </p>
      </div>

      <div className="mb-5 flex gap-2">
        <button
          onClick={() => switchTab("open")}
          className={`flex items-center gap-2 rounded-lg px-3.5 py-2 text-sm ${
            tab === "open" ? "bg-white/10 text-white" : "text-white/50 hover:bg-white/5 hover:text-white"
          }`}
        >
          À traiter
          {openCount > 0 && (
            <span className="rounded-full bg-red-500/20 px-2 py-0.5 text-xs font-semibold text-red-300">{openCount}</span>
          )}
        </button>
        <button
          onClick={() => switchTab("resolved")}
          className={`rounded-lg px-3.5 py-2 text-sm ${
            tab === "resolved" ? "bg-white/10 text-white" : "text-white/50 hover:bg-white/5 hover:text-white"
          }`}
        >
          Traités
        </button>
      </div>

      {error && (
        <p className="mb-4 rounded-lg border border-red-500/20 bg-red-500/10 px-4 py-3 text-sm text-red-300">{error}</p>
      )}

      {loading && !result && (
        <PageSkeleton withTitle={false} />
      )}

      {result && result.data.length === 0 && !loading && (
        <div className="flex flex-col items-center gap-2 rounded-2xl border border-white/5 bg-white/[0.03] py-16 text-sm text-white/40">
          <CheckCircle2 className="h-6 w-6 text-emerald-400" />
          {tab === "open" ? "Aucun incident à traiter." : "Aucun incident traité pour l'instant."}
        </div>
      )}

      {result && result.data.length > 0 && (
        <div className="space-y-3">
          {result.data.map((incident) => (
            <section key={incident.id} className="rounded-2xl border border-white/5 bg-white/[0.03] p-5">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div className="min-w-0">
                  <p className="flex items-center gap-2 text-sm font-semibold">
                    {!incident.resolved_at && <CircleAlert className="h-4 w-4 shrink-0 text-red-400" />}
                    {incident.type_label}
                  </p>
                  <p className="mt-1 text-xs text-white/40">Signalé le {formatDate(incident.created_at)}</p>
                </div>
                <p className="text-lg font-bold">{formatXAF(incident.amount)}</p>
              </div>

              <div className="mt-4 grid gap-4 text-sm sm:grid-cols-2 lg:grid-cols-4">
                <div>
                  <p className="text-xs text-white/40">Commande</p>
                  {incident.order ? (
                    <Link href={`/dashboard/commandes/${incident.order.id}`} className="text-brand-orange hover:underline">
                      {incident.order.order_reference}
                    </Link>
                  ) : (
                    "—"
                  )}
                  {incident.order && <p className="text-xs text-white/40">Statut : {statusLabel(incident.order.status)}</p>}
                </div>
                <div>
                  <p className="text-xs text-white/40">Client</p>
                  <p>{incident.order?.client_name ?? "—"}</p>
                  {incident.order?.client_phone && <p className="text-xs text-white/40">{incident.order.client_phone}</p>}
                </div>
                <div>
                  <p className="text-xs text-white/40">Paiement</p>
                  <p>
                    {incident.payment?.provider ? (PROVIDER_LABELS[incident.payment.provider] ?? incident.payment.provider) : "—"}
                    {incident.payment && ` · ${METHOD_LABELS[incident.payment.payment_method] ?? incident.payment.payment_method}`}
                  </p>
                  {incident.payment?.payment_phone && (
                    <p className="text-xs text-white/40">Débité sur {incident.payment.payment_phone}</p>
                  )}
                </div>
                <div className="min-w-0">
                  <p className="text-xs text-white/40">Référence(s) transaction</p>
                  {paidAttempts(incident).length > 0 ? (
                    paidAttempts(incident).map((attempt) => (
                      <p key={attempt.transaction_reference} className="truncate font-mono text-xs">
                        {PROVIDER_LABELS[attempt.provider] ?? attempt.provider} · {attempt.transaction_reference}
                      </p>
                    ))
                  ) : (
                    <p className="truncate font-mono text-xs">{incident.payment?.transaction_reference ?? "—"}</p>
                  )}
                </div>
              </div>

              {incident.resolved_at ? (
                <div className="mt-4 rounded-lg bg-emerald-500/[0.06] px-3 py-2 text-xs text-emerald-200/90">
                  Traité le {formatDate(incident.resolved_at)}
                  {incident.resolved_by && ` par ${incident.resolved_by}`} : {incident.resolution_note}
                </div>
              ) : resolvingId === incident.id ? (
                <div className="mt-4 space-y-2">
                  <textarea
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                    rows={2}
                    placeholder="Ce qui a été fait — ex. « Remboursé via Campay le 03/12, réf. … »"
                    className="w-full rounded-lg border border-white/10 bg-white/[0.03] px-3 py-2 text-sm text-white placeholder:text-white/30 focus:border-brand-orange/50 focus:outline-none"
                  />
                  {noteError && <p className="text-xs text-red-300">{noteError}</p>}
                  <div className="flex gap-2">
                    <button
                      onClick={() => resolve(incident)}
                      disabled={saving}
                      className="flex items-center gap-2 rounded-lg bg-gradient-to-r from-brand-orange to-brand-orange-dark px-4 py-2 text-sm font-semibold text-white disabled:opacity-40"
                    >
                      {saving && <Loader2 className="h-4 w-4 animate-spin" />}
                      Marquer comme traité
                    </button>
                    <button
                      onClick={() => setResolvingId(null)}
                      disabled={saving}
                      className="rounded-lg border border-white/10 px-3.5 py-2 text-sm text-white/70 hover:bg-white/5"
                    >
                      Annuler
                    </button>
                  </div>
                </div>
              ) : (
                <button
                  onClick={() => startResolving(incident)}
                  className="mt-4 rounded-lg border border-white/10 px-3.5 py-2 text-sm text-white/70 hover:bg-white/5 hover:text-white"
                >
                  Marquer comme traité…
                </button>
              )}
            </section>
          ))}

          {result.meta.last_page > 1 && (
            <div className="flex items-center justify-between pt-2 text-xs text-white/40">
              <span>
                {result.meta.total} incident{result.meta.total > 1 ? "s" : ""}
              </span>
              <div className="flex items-center gap-2">
                <button aria-label="Page précédente" title="Page précédente"
                  onClick={() => setPage((p) => p - 1)}
                  disabled={page <= 1 || loading}
                  className="flex h-8 w-8 items-center justify-center rounded-lg border border-white/10 hover:bg-white/5 disabled:opacity-40"
                >
                  <ChevronLeft className="h-4 w-4" />
                </button>
                <span>
                  {page} / {result.meta.last_page}
                </span>
                <button aria-label="Page suivante" title="Page suivante"
                  onClick={() => setPage((p) => p + 1)}
                  disabled={page >= result.meta.last_page || loading}
                  className="flex h-8 w-8 items-center justify-center rounded-lg border border-white/10 hover:bg-white/5 disabled:opacity-40"
                >
                  <ChevronRight className="h-4 w-4" />
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
