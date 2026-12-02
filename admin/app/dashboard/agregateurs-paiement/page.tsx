"use client";

import { useEffect, useState } from "react";
import { CheckCircle2, ChevronRight, CircleAlert, KeyRound, Loader2, PlugZap, Radio } from "lucide-react";
import { apiFetch, ApiError } from "@/lib/api";

// Admin "Agrégateurs de paiement": which payment aggregator new online
// payments go through (Maviance or Campay), switchable at any time — e.g.
// when one is having an outage. Payments already started stay with the
// aggregator that started them. Backed by Admin\PaymentSettingController.

type Provider = {
  key: string;
  label: string;
  configured: boolean;
  methods: string[];
  sandbox: boolean;
};

type PaymentSettings = {
  active_provider: string;
  updated_at: string | null;
  providers: Provider[];
};

const METHOD_LABELS: Record<string, string> = {
  mobile_money: "Mobile Money (MTN, Orange)",
  carte: "Carte bancaire",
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
    if (!confirm(`Basculer tous les nouveaux paiements en ligne vers ${provider.label} ?`)) return;
    setSwitching(provider.key);
    setError(null);
    setSuccess(null);
    try {
      const res = await apiFetch<{ data: PaymentSettings }>("/admin/payment-settings", {
        method: "PUT",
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
    <div className="-m-8 min-h-screen bg-[#0b0d12] p-8 text-white">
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
                          Clés API configurées
                        </span>
                      ) : (
                        <span className="flex items-center gap-1 rounded-full bg-amber-500/10 px-2.5 py-1 text-amber-300">
                          <CircleAlert className="h-3 w-3" />
                          Clés API manquantes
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
                    disabled={!provider.configured || testing === provider.key}
                    className="flex items-center gap-2 rounded-lg border border-white/10 px-3.5 py-2 text-sm text-white/70 hover:bg-white/5 hover:text-white disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    {testing === provider.key ? <Loader2 className="h-4 w-4 animate-spin" /> : <PlugZap className="h-4 w-4" />}
                    Tester la connexion
                  </button>
                  {!active && (
                    <button
                      onClick={() => activate(provider)}
                      disabled={!provider.configured || switching !== null}
                      title={provider.configured ? undefined : "Ajoutez d'abord les clés API sur le serveur."}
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
    </div>
  );
}
