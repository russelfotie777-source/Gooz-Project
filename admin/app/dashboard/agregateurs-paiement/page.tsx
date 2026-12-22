"use client";

import { useEffect, useState } from "react";
import { CheckCircle2, ChevronRight, CircleAlert, KeyRound, Loader2, PlugZap, Radio } from "lucide-react";
import { apiFetch, ApiError } from "@/lib/api";
import { confirmDialog } from "@/lib/confirmDialog";
import { formatDate } from "@/lib/format";

// Admin "Agrégateurs de paiement": which payment aggregator new online
// payments go through (Maviance or Campay), switchable at any time — e.g.
// when one is having an outage. Payments already started stay with the
// aggregator that started them. Backed by Admin\PaymentSettingController.

type Provider = {
  key: string;
  label: string;
  /** Ready to take payments end to end: API keys + webhook secret. */
  configured: boolean;
  /** What is still missing on the server (empty once configured). */
  missing: string[];
  /** API keys present — enough to test the connection. */
  api_ready: boolean;
  methods: string[];
  sandbox: boolean;
  /** Where the aggregator must send its callbacks — declared on its side. */
  webhook_url: string;
  /** Payments still waiting on it (they stay with it after a switch). */
  pending_payments: number;
};

type ProviderSwitch = {
  from_provider: string | null;
  to_provider: string;
  by: string | null;
  at: string;
};

type PaymentSettings = {
  active_provider: string;
  updated_at: string | null;
  updated_by: string | null;
  history: ProviderSwitch[];
  providers: Provider[];
};

const METHOD_LABELS: Record<string, string> = {
  mobile_money: "Mobile Money (MTN, Orange)",
  carte: "Carte bancaire",
};

// What to set in the aggregator's dashboard for its callbacks to reach us.
const WEBHOOK_NOTES: Record<string, string> = {
  enkap: "À déclarer dans le portail marchand Maviance, suivie de ?token=<ENKAP_WEBHOOK_TOKEN>. Maviance y ajoute la référence de la commande.",
  campay: "À déclarer comme « Callback URL » de l'application dans le tableau de bord Campay.",
};

// How the shopper pays with each aggregator — shown so the choice is made
// knowing its effect on the checkout.
const FLOW_NOTES: Record<string, string> = {
  enkap: "Le client est redirigé vers la page de paiement Maviance. Pas de paiement par carte.",
  campay:
    "Mobile Money : la demande de paiement arrive directement sur le téléphone du client, sans quitter le site. Carte : page de paiement sécurisée Campay.",
};

export default function PaymentProvidersPage() {
  const [settings, setSettings] = useState<PaymentSettings | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [switching, setSwitching] = useState<string | null>(null);
  const [testing, setTesting] = useState<string | null>(null);
  const [testResults, setTestResults] = useState<Record<string, { ok: boolean; message: string }>>({});

  useEffect(() => {
    apiFetch<{ data: PaymentSettings }>("/admin/payment-settings")
      .then((res) => setSettings(res.data))
      .catch(() => setError("Impossible de charger la configuration des paiements."));
  }, []);

  async function activate(provider: Provider) {
    const current = settings?.providers.find((p) => p.key === settings.active_provider);
    const stillPending = current?.pending_payments
      ? `\n\n${current.pending_payments} paiement(s) en cours resteront suivis par ${current.label}.`
      : "";
    if (!(await confirmDialog(`Basculer tous les nouveaux paiements en ligne vers ${provider.label} ?${stillPending}`))) return;
    setSwitching(provider.key);
    setError(null);
    setSuccess(null);
    try {
      const res = await apiFetch<{ data: PaymentSettings }>("/admin/payment-settings", {
        method: "PUT",
        toast: false,
        body: JSON.stringify({ active_provider: provider.key }),
      });
      setSettings(res.data);
      setSuccess(`${provider.label} est maintenant l'agrégateur actif.`);
    } catch (err) {
      setError(err instanceof ApiError ? (Object.values(err.errors ?? {})[0]?.[0] ?? err.message) : "Échec du changement.");
    } finally {
      setSwitching(null);
    }
  }

  async function test(provider: Provider) {
    setTesting(provider.key);
    try {
      const res = await apiFetch<{ ok: boolean; message: string }>("/admin/payment-settings/test", {
        method: "POST",
        body: JSON.stringify({ provider: provider.key }),
      });
      setTestResults((prev) => ({ ...prev, [provider.key]: res }));
    } catch (err) {
      setTestResults((prev) => ({
        ...prev,
        [provider.key]: { ok: false, message: err instanceof ApiError ? err.message : "Test impossible." },
      }));
    } finally {
      setTesting(null);
    }
  }

  return (
    <div className="text-white">
      <div className="mb-4 flex items-center gap-1.5 text-xs text-white/40">
        <span>Paramètres</span>
        <ChevronRight className="h-3 w-3" />
        <span>Agrégateurs de paiement</span>
      </div>

      <div className="mb-6">
        <h1 className="text-2xl font-bold">Agrégateurs de paiement</h1>
        <p className="mt-1 max-w-3xl text-sm text-white/40">
          Choisissez par quel agrégateur passent les nouveaux paiements en ligne. En cas de problème chez l&apos;un,
          basculez sur l&apos;autre : le changement est immédiat. Les paiements déjà en cours restent suivis par
          l&apos;agrégateur qui les a lancés.
        </p>
      </div>

      {error && (
        <p className="mb-4 rounded-lg border border-red-500/20 bg-red-500/10 px-4 py-3 text-sm text-red-300">{error}</p>
      )}
      {success && (
        <p className="mb-4 rounded-lg border border-emerald-500/20 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-300">
          {success}
        </p>
      )}

      {!settings && !error && (
        <div className="flex items-center gap-2 py-16 text-sm text-white/40">
          <Loader2 className="h-4 w-4 animate-spin" />
          Chargement…
        </div>
      )}

      {settings && (
        <div className="grid gap-4 lg:grid-cols-2">
          {settings.providers.map((provider) => {
            const active = provider.key === settings.active_provider;
            const result = testResults[provider.key];
            return (
              <section
                key={provider.key}
                className={`flex flex-col rounded-2xl border p-6 ${
                  active ? "border-brand-orange/50 bg-brand-orange/[0.06]" : "border-white/5 bg-white/[0.03]"
                }`}
              >
                <div className="mb-4 flex items-start justify-between gap-3">
                  <div>
                    <h2 className="text-lg font-semibold">{provider.label}</h2>
                    <div className="mt-2 flex flex-wrap gap-2 text-xs">
                      {active && (
                        <span className="flex items-center gap-1 rounded-full bg-brand-orange/15 px-2.5 py-1 font-medium text-brand-orange">
                          <Radio className="h-3 w-3" />
                          Actif
                        </span>
                      )}
                      {provider.configured ? (
                        <span className="flex items-center gap-1 rounded-full bg-emerald-500/10 px-2.5 py-1 text-emerald-300">
                          <KeyRound className="h-3 w-3" />
                          Configuration complète
                        </span>
                      ) : (
                        <span className="flex items-center gap-1 rounded-full bg-amber-500/10 px-2.5 py-1 text-amber-300">
                          <CircleAlert className="h-3 w-3" />
                          Configuration incomplète
                        </span>
                      )}
                      {provider.sandbox && (
                        <span className="rounded-full bg-white/10 px-2.5 py-1 text-white/60">Mode test (sandbox)</span>
                      )}
                    </div>
                  </div>
                </div>

                <p className="mb-2 text-xs font-medium uppercase tracking-wide text-white/30">Moyens de paiement</p>
                <ul className="mb-3 space-y-1 text-sm text-white/80">
                  {provider.methods.map((method) => (
                    <li key={method} className="flex items-center gap-2">
                      <CheckCircle2 className="h-4 w-4 text-emerald-400" />
                      {METHOD_LABELS[method] ?? method}
                    </li>
                  ))}
                </ul>
                {FLOW_NOTES[provider.key] && <p className="mb-5 text-sm text-white/40">{FLOW_NOTES[provider.key]}</p>}

                <p className="mb-1 text-xs font-medium uppercase tracking-wide text-white/30">URL de notification (webhook)</p>
                <code className="mb-1 block break-all rounded-lg bg-black/30 px-3 py-2 text-xs text-white/80">{provider.webhook_url}</code>
                {WEBHOOK_NOTES[provider.key] && <p className="mb-4 text-xs text-white/40">{WEBHOOK_NOTES[provider.key]}</p>}

                <p className="mb-4 text-sm text-white/60">
                  {provider.pending_payments > 0
                    ? `${provider.pending_payments} paiement(s) en cours suivi(s) par ${provider.label}.`
                    : "Aucun paiement en cours."}
                </p>

                {/* Without the webhook secret every confirmation the aggregator sends is refused:
                    activation is blocked server-side until everything listed here is set. */}
                {provider.missing.length > 0 && (
                  <div className="mb-4 rounded-lg border border-amber-500/20 bg-amber-500/[0.06] px-3 py-2 text-xs text-amber-200/90">
                    <p className="mb-1 font-medium">À renseigner sur le serveur :</p>
                    <ul className="list-disc space-y-0.5 pl-4">
                      {provider.missing.map((item) => (
                        <li key={item}>{item}</li>
                      ))}
                    </ul>
                  </div>
                )}

                {result && (
                  <p
                    className={`mb-4 rounded-lg px-3 py-2 text-xs ${
                      result.ok ? "bg-emerald-500/10 text-emerald-300" : "bg-red-500/10 text-red-300"
                    }`}
                  >
                    {result.message}
                  </p>
                )}

                <div className="mt-auto flex flex-wrap gap-2">
                  <button
                    onClick={() => test(provider)}
                    disabled={!provider.api_ready || testing === provider.key}
                    className="flex items-center gap-2 rounded-lg border border-white/10 px-3.5 py-2 text-sm text-white/70 hover:bg-white/5 hover:text-white disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    {testing === provider.key ? <Loader2 className="h-4 w-4 animate-spin" /> : <PlugZap className="h-4 w-4" />}
                    Tester la connexion
                  </button>
                  {!active && (
                    <button
                      onClick={() => activate(provider)}
                      disabled={!provider.configured || switching !== null}
                      title={provider.configured ? undefined : "Complétez d'abord la configuration sur le serveur."}
                      className="flex items-center gap-2 rounded-lg bg-gradient-to-r from-brand-orange to-brand-orange-dark px-4 py-2 text-sm font-semibold text-white shadow-lg shadow-brand-orange/20 hover:brightness-105 disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      {switching === provider.key && <Loader2 className="h-4 w-4 animate-spin" />}
                      Activer {provider.label}
                    </button>
                  )}
                </div>
              </section>
            );
          })}
        </div>
      )}

      {settings && (
        <section className="mt-6 rounded-2xl border border-white/5 bg-white/[0.03] p-6">
          <h2 className="mb-1 text-sm font-semibold text-white/70">Historique des bascules</h2>
          {settings.updated_by && (
            <p className="mb-4 text-xs text-white/40">
              Dernière modification le {formatDate(settings.updated_at)} par {settings.updated_by}.
            </p>
          )}
          {settings.history.length === 0 ? (
            <p className="text-sm text-white/30">Aucune bascule enregistrée.</p>
          ) : (
            <ul className="space-y-2 text-sm">
              {settings.history.map((change, index) => (
                <li key={`${change.at}-${index}`} className="flex flex-wrap gap-x-2 text-white/70">
                  <span className="text-white/40">{formatDate(change.at)}</span>
                  <span>
                    {labelFor(settings, change.from_provider)} → <strong className="text-white">{labelFor(settings, change.to_provider)}</strong>
                  </span>
                  {change.by && <span className="text-white/40">par {change.by}</span>}
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
    </div>
  );
}

function labelFor(settings: PaymentSettings, key: string | null): string {
  if (!key) return "—";
  return settings.providers.find((p) => p.key === key)?.label ?? key;
}
