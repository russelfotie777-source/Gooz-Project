"use client";

import { useCallback, useEffect, useState } from "react";
import { AlertCircle, CheckCircle2, X } from "lucide-react";
import { registerToastHost, type ToastInput } from "@/lib/toast";

type Item = ToastInput & { id: number };

const DURATION_MS = 4000;
let nextId = 1;

/** Stack of confirmation messages in the top-right corner; mount once. */
export function ToastHost() {
  const [items, setItems] = useState<Item[]>([]);

  const dismiss = useCallback((id: number) => {
    setItems((current) => current.filter((item) => item.id !== id));
  }, []);

  useEffect(
    () =>
      registerToastHost((toast) => {
        const id = nextId++;
        // One save can fire several requests (product + its images…): show
        // one message, not a pile of identical ones.
        setItems((current) => [
          ...current.filter((item) => item.title !== toast.title || item.message !== toast.message),
          { ...toast, id },
        ].slice(-4));
        setTimeout(() => dismiss(id), DURATION_MS);
      }),
    [dismiss]
  );

  if (items.length === 0) return null;

  return (
    <div
      aria-live="polite"
      className="pointer-events-none fixed inset-x-3 top-3 z-[80] flex flex-col items-stretch gap-2 sm:inset-x-auto sm:right-6 sm:top-6 sm:w-80"
    >
      {items.map((item) => {
        const error = item.tone === "error";
        return (
          <div
            key={item.id}
            role="status"
            className="pointer-events-auto flex items-start gap-3 rounded-xl border border-white/10 bg-[#12141c] p-4 text-white shadow-2xl animate-fade-in-up"
          >
            {error ? (
              <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-red-400" />
            ) : (
              <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-400" />
            )}
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold">{item.title}</p>
              {item.message && <p className="mt-0.5 text-xs text-white/50">{item.message}</p>}
            </div>
            <button
              type="button"
              onClick={() => dismiss(item.id)}
              aria-label="Fermer"
              className="text-white/30 hover:text-white/60"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        );
      })}
    </div>
  );
}
