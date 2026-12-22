"use client";

import { useEffect, useState } from "react";
import { AlertTriangle, HelpCircle } from "lucide-react";
import { registerConfirmDialog, type ConfirmRequest } from "@/lib/confirmDialog";

// Destructive or hard-to-undo actions get a red button.
const DANGER = /supprim|annul|retir|fermer|définitiv|échou/i;

function splitMessage(message: string): { title: string; detail: string } {
  const match = message.match(/^(.+?\?)\s+([\s\S]+)$/);
  return match ? { title: match[1], detail: match[2].trim() } : { title: message, detail: "" };
}

function confirmLabel(title: string): string {
  if (/^supprimer/i.test(title)) return "Supprimer";
  if (/^annuler/i.test(title)) return "Oui, annuler";
  if (/^retirer/i.test(title)) return "Retirer";
  if (/^fermer/i.test(title)) return "Fermer la session";
  return "Confirmer";
}

/** Renders the requests made through confirmDialog(); mount once. */
export function ConfirmDialogHost() {
  const [request, setRequest] = useState<ConfirmRequest | null>(null);

  useEffect(() => registerConfirmDialog(setRequest), []);

  useEffect(() => {
    if (!request) return;
    const current = request;
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        current.resolve(false);
        setRequest(null);
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [request]);

  if (!request) return null;

  const { title, detail } = splitMessage(request.message);
  const danger = DANGER.test(title);

  function answer(confirmed: boolean) {
    request?.resolve(confirmed);
    setRequest(null);
  }

  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center bg-black/60 px-4 backdrop-blur-sm"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) answer(false);
      }}
    >
      <div
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="confirm-dialog-title"
        className="w-full max-w-md rounded-2xl border border-white/10 bg-[#12141c] p-6 text-white shadow-2xl animate-fade-in-up"
      >
        <div className="flex items-start gap-4">
          <div
            className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full ${
              danger ? "bg-red-500/10 text-red-400" : "bg-brand-orange/10 text-brand-orange"
            }`}
          >
            {danger ? <AlertTriangle className="h-5 w-5" /> : <HelpCircle className="h-5 w-5" />}
          </div>
          <div className="min-w-0 flex-1">
            <h2 id="confirm-dialog-title" className="text-base font-semibold">
              {title}
            </h2>
            {detail && <p className="mt-1.5 whitespace-pre-line text-sm text-white/50">{detail}</p>}
          </div>
        </div>

        <div className="mt-6 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <button
            type="button"
            autoFocus={danger}
            onClick={() => answer(false)}
            className="rounded-lg border border-white/10 px-4 py-2 text-sm font-medium text-white/70 transition-colors hover:bg-white/5 hover:text-white"
          >
            Retour
          </button>
          <button
            type="button"
            autoFocus={!danger}
            onClick={() => answer(true)}
            className={`rounded-lg px-4 py-2 text-sm font-semibold text-white transition-colors ${
              danger ? "bg-red-500 hover:bg-red-600" : "bg-brand-orange hover:brightness-110"
            }`}
          >
            {confirmLabel(title)}
          </button>
        </div>
      </div>
    </div>
  );
}
