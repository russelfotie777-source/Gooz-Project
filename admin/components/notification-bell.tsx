"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import type { LucideIcon } from "lucide-react";
import {
  Bell,
  BellRing,
  Boxes,
  CheckCheck,
  CircleAlert,
  LifeBuoy,
  Monitor,
  ShoppingBag,
  Star,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import { apiFetch } from "@/lib/api";
import {
  currentPermission,
  enableDesktopPush,
  onForegroundPush,
  registerPushToken,
  showLocalNotification,
  type DesktopPushState,
} from "@/lib/alerts/push";
import { isAlertSoundEnabled, playAlertSound, setAlertSoundEnabled, unlockAlertSound } from "@/lib/alerts/sound";

// The admin's notification bell: everything that needs the team's attention
// (new order, review to moderate, customer ticket, payment incident, low
// stock — see the backend's StaffAlerts). Polls GET /admin/alerts; a new
// alert rings (Web Audio chime), shows a toast and bumps the tab title.
// Desktop (OS) notifications, also with the admin closed, come from push
// (lib/alerts/push.ts + public/firebase-messaging-sw.js).

type Alert = {
  id: number;
  type: string;
  title: string;
  body: string | null;
  link: string | null;
  read_at: string | null;
  created_at: string;
};

type AlertsResponse = { data: Alert[]; unread_count: number };

const POLL_MS = 15_000;

const TYPE_ICONS: Record<string, { icon: LucideIcon; className: string }> = {
  order: { icon: ShoppingBag, className: "bg-emerald-500/15 text-emerald-400" },
  review: { icon: Star, className: "bg-amber-500/15 text-amber-400" },
  ticket: { icon: LifeBuoy, className: "bg-sky-500/15 text-sky-400" },
  payment_incident: { icon: CircleAlert, className: "bg-red-500/15 text-red-400" },
  low_stock: { icon: Boxes, className: "bg-orange-500/15 text-orange-400" },
};

const relativeTime = new Intl.RelativeTimeFormat("fr", { numeric: "auto" });

function timeAgo(iso: string): string {
  const seconds = Math.round((new Date(iso).getTime() - Date.now()) / 1000);
  if (seconds > -60) return "à l'instant";
  const minutes = Math.round(seconds / 60);
  if (minutes > -60) return relativeTime.format(minutes, "minute");
  const hours = Math.round(minutes / 60);
  if (hours > -24) return relativeTime.format(hours, "hour");
  return relativeTime.format(Math.round(hours / 24), "day");
}

export function NotificationBell() {
  const router = useRouter();
  const [alerts, setAlerts] = useState<Alert[]>([]);
  const [unread, setUnread] = useState(0);
  const [open, setOpen] = useState(false);
  const [toast, setToast] = useState<Alert | null>(null);
  const [soundOn, setSoundOn] = useState(true);
  const [desktop, setDesktop] = useState<DesktopPushState>("unsupported");

  const lastIdRef = useRef(0);
  const loadedRef = useRef(false);
  const pushActiveRef = useRef(false);
  const soundOnRef = useRef(true);
  const panelRef = useRef<HTMLDivElement>(null);

  const poll = useCallback(async () => {
    let res: AlertsResponse;
    try {
      const after = lastIdRef.current;
      res = await apiFetch<AlertsResponse>(`/admin/alerts${after ? `?after=${after}` : ""}`);
    } catch {
      return; // Next poll will retry; the bell just stays as it was.
    }

    setUnread(res.unread_count);
    if (res.data.length === 0) {
      loadedRef.current = true;
      return;
    }

    lastIdRef.current = Math.max(lastIdRef.current, ...res.data.map((a) => a.id));
    setAlerts((prev) => {
      const known = new Set(prev.map((a) => a.id));
      return [...res.data.filter((a) => !known.has(a.id)), ...prev].slice(0, 30);
    });

    // The first load only fills the list: what was already there before
    // the admin opened doesn't ring.
    if (!loadedRef.current) {
      loadedRef.current = true;
      return;
    }

    const fresh = res.data.filter((a) => !a.read_at);
    if (fresh.length === 0) return;

    if (soundOnRef.current) playAlertSound();
    setToast(fresh[0]);

    // Without push on this browser (unsupported or not registered), the
    // bell itself raises the OS notification while the tab is hidden.
    if (document.hidden && !pushActiveRef.current) {
      for (const alert of fresh.slice(0, 3)) {
        void showLocalNotification(alert.title, alert.body ?? "", alert.link ?? "/dashboard");
      }
    }
  }, []);

  // Polling, + right away when the tab comes back or a push arrives.
  useEffect(() => {
    // Client-only preferences, read once mounted (not during render: the
    // server render has no localStorage / Notification).
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setSoundOn(isAlertSoundEnabled());
    soundOnRef.current = isAlertSoundEnabled();
    setDesktop(currentPermission());

    void poll();
    const interval = window.setInterval(() => void poll(), POLL_MS);
    const onVisible = () => {
      if (!document.hidden) void poll();
    };
    document.addEventListener("visibilitychange", onVisible);

    // Browsers only allow sound after a first interaction with the page.
    const unlock = () => unlockAlertSound();
    window.addEventListener("pointerdown", unlock, { once: true });
    window.addEventListener("keydown", unlock, { once: true });

    let stopForeground: () => void = () => {};
    // Already allowed on this browser: re-register silently (the push
    // token can rotate), no prompt.
    if (currentPermission() === "active") {
      registerPushToken()
        .then((ok) => {
          pushActiveRef.current = ok;
          setDesktop(ok ? "active" : "local");
          return ok ? onForegroundPush(() => void poll()) : () => {};
        })
        .then((stop) => (stopForeground = stop))
        .catch(() => {});
    }

    // A click on an OS notification focuses this tab and asks it to open
    // the alert's page (see public/firebase-messaging-sw.js).
    const onSwMessage = (event: MessageEvent) => {
      if (event.data?.type === "admin-alert-open" && typeof event.data.link === "string") {
        router.push(event.data.link);
        void poll();
      }
    };
    navigator.serviceWorker?.addEventListener("message", onSwMessage);

    return () => {
      window.clearInterval(interval);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("pointerdown", unlock);
      window.removeEventListener("keydown", unlock);
      navigator.serviceWorker?.removeEventListener("message", onSwMessage);
      stopForeground();
    };
  }, [poll, router]);

  // Unread count in the tab title: visible from any other tab.
  useEffect(() => {
    const base = document.title.replace(/^\(\d+\+?\)\s*/, "");
    document.title = unread > 0 ? `(${unread > 99 ? "99+" : unread}) ${base}` : base;
  }, [unread]);

  useEffect(() => {
    if (!toast) return;
    const timeout = window.setTimeout(() => setToast(null), 7000);
    return () => window.clearTimeout(timeout);
  }, [toast]);

  // Close the panel on an outside click / Escape.
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (panelRef.current && !panelRef.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  async function openAlert(alert: Alert) {
    setOpen(false);
    setToast(null);
    if (!alert.read_at) {
      setAlerts((prev) => prev.map((a) => (a.id === alert.id ? { ...a, read_at: new Date().toISOString() } : a)));
      setUnread((n) => Math.max(0, n - 1));
      void apiFetch(`/admin/alerts/${alert.id}/read`, { method: "POST" }).catch(() => {});
    }
    if (alert.link) router.push(alert.link);
  }

  async function markAllRead() {
    const now = new Date().toISOString();
    setAlerts((prev) => prev.map((a) => (a.read_at ? a : { ...a, read_at: now })));
    setUnread(0);
    await apiFetch("/admin/alerts/read-all", { method: "POST" }).catch(() => {});
  }

  function toggleSound() {
    const next = !soundOn;
    setSoundOn(next);
    soundOnRef.current = next;
    setAlertSoundEnabled(next);
    if (next) playAlertSound();
  }

  async function activateDesktop() {
    const state = await enableDesktopPush();
    setDesktop(state);
    if (state === "active") {
      pushActiveRef.current = true;
      void onForegroundPush(() => void poll());
    }
  }

  async function testNotification() {
    playAlertSound();
    await showLocalNotification(
      "Test — Shopitech Admin",
      "Les notifications du bureau fonctionnent sur cet ordinateur.",
      "/dashboard"
    );
  }

  return (
    <>
      <div className="relative" ref={panelRef}>
        <button
          onClick={() => setOpen((o) => !o)}
          className="relative flex h-9 w-9 items-center justify-center rounded-lg text-white/60 transition-colors hover:bg-white/5 hover:text-white"
          aria-label={unread > 0 ? `Notifications : ${unread} non lue(s)` : "Notifications"}
        >
          {unread > 0 ? <BellRing className="h-5 w-5" /> : <Bell className="h-5 w-5" />}
          {unread > 0 && (
            <span className="absolute -right-0.5 -top-0.5 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-red-500 px-1 text-[10px] font-bold text-white">
              {unread > 99 ? "99+" : unread}
            </span>
          )}
        </button>

        {open && (
          <div className="fixed inset-x-2 top-14 z-50 flex max-h-[calc(100dvh-64px)] flex-col lg:inset-x-auto lg:left-[264px] lg:top-3 lg:max-h-[calc(100vh-24px)] lg:w-[400px] overflow-hidden rounded-2xl border border-white/10 bg-[#12141c] text-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-white/5 px-4 py-3">
              <p className="flex items-center gap-2 text-sm font-semibold">
                Notifications
                {unread > 0 && (
                  <span className="rounded-full bg-red-500/15 px-2 py-0.5 text-[11px] font-semibold text-red-400">
                    {unread} non lue{unread > 1 ? "s" : ""}
                  </span>
                )}
              </p>
              <div className="flex items-center gap-1">
                {unread > 0 && (
                  <button
                    onClick={markAllRead}
                    className="flex items-center gap-1 whitespace-nowrap rounded-lg px-2 py-1 text-xs text-white/50 hover:bg-white/5 hover:text-white"
                  >
                    <CheckCheck className="h-3.5 w-3.5" />
                    Tout lire
                  </button>
                )}
                <button
                  onClick={() => setOpen(false)}
                  className="rounded-lg p-1 text-white/40 hover:bg-white/5 hover:text-white"
                  aria-label="Fermer"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto">
              {alerts.length === 0 ? (
                <p className="px-4 py-10 text-center text-sm text-white/30">Aucune notification pour le moment.</p>
              ) : (
                <ul>
                  {alerts.map((alert) => {
                    const style = TYPE_ICONS[alert.type] ?? { icon: Bell, className: "bg-white/10 text-white/60" };
                    const Icon = style.icon;
                    return (
                      <li key={alert.id}>
                        <button
                          onClick={() => openAlert(alert)}
                          className={`flex w-full items-start gap-3 border-b border-white/5 px-4 py-3 text-left transition-colors last:border-0 hover:bg-white/[0.04] ${
                            alert.read_at ? "opacity-60" : ""
                          }`}
                        >
                          <span className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${style.className}`}>
                            <Icon className="h-4 w-4" />
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="flex items-center gap-2">
                              <span className="truncate text-sm font-medium">{alert.title}</span>
                              {!alert.read_at && <span className="h-2 w-2 shrink-0 rounded-full bg-brand-orange" />}
                            </span>
                            {alert.body && <span className="mt-0.5 line-clamp-2 block text-xs text-white/50">{alert.body}</span>}
                            <span className="mt-1 block text-[11px] text-white/30">{timeAgo(alert.created_at)}</span>
                          </span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>

            <div className="flex flex-col gap-2 border-t border-white/5 bg-white/[0.02] px-4 py-3 text-xs">
              <button
                onClick={toggleSound}
                className="flex items-center gap-2 text-white/60 hover:text-white"
              >
                {soundOn ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />}
                Son des notifications : {soundOn ? "activé" : "coupé"}
              </button>

              <div className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-2 text-white/60">
                  <Monitor className="h-4 w-4" />
                  {desktop === "active" && "Notifications du bureau activées"}
                  {desktop === "local" && "Activées tant que l'admin est ouvert (ce navigateur ne reçoit pas les envois en arrière-plan)"}
                  {desktop === "default" && "Notifications du bureau désactivées"}
                  {desktop === "denied" && "Bloquées par le navigateur : autorisez-les dans les réglages du site"}
                  {desktop === "unsupported" && "Non disponibles sur ce navigateur"}
                  {desktop === "error" && "Activation impossible, réessayez"}
                </span>
                {(desktop === "default" || desktop === "error") && (
                  <button
                    onClick={activateDesktop}
                    className="shrink-0 rounded-lg bg-brand-orange px-2.5 py-1 font-semibold text-white hover:opacity-90"
                  >
                    Activer
                  </button>
                )}
                {(desktop === "active" || desktop === "local") && (
                  <button
                    onClick={testNotification}
                    className="shrink-0 rounded-lg border border-white/10 px-2.5 py-1 text-white/70 hover:bg-white/5"
                  >
                    Tester
                  </button>
                )}
              </div>
            </div>
          </div>
        )}
      </div>

      {toast && (
        <button
          onClick={() => openAlert(toast)}
          className="fixed inset-x-3 top-3 z-50 flex items-start sm:inset-x-auto sm:right-6 sm:top-6 sm:w-96 gap-3 rounded-xl border border-white/10 bg-[#12141c] p-4 text-left shadow-2xl animate-fade-in-up"
        >
          <BellRing className="mt-0.5 h-5 w-5 shrink-0 text-brand-orange" />
          <span className="min-w-0 flex-1">
            <span className="block text-sm font-semibold text-white">{toast.title}</span>
            {toast.body && <span className="mt-0.5 line-clamp-2 block text-xs text-white/50">{toast.body}</span>}
          </span>
          <span
            role="button"
            tabIndex={0}
            aria-label="Fermer"
            onClick={(e) => {
              e.stopPropagation();
              setToast(null);
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.stopPropagation();
                setToast(null);
              }
            }}
            className="text-white/30 hover:text-white/60"
          >
            <X className="h-4 w-4" />
          </span>
        </button>
      )}
    </>
  );
}
