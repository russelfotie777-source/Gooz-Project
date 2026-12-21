import { apiFetch } from "@/lib/api";
import { FIREBASE_VAPID_KEY, firebaseConfig } from "./firebase";

// Desktop notifications for the admin team: registers this browser with
// Firebase Cloud Messaging and gives its token to the backend
// (POST /admin/device-tokens), which then pushes every staff alert to it
// (SendStaffPushJob). public/firebase-messaging-sw.js shows them as OS
// notifications whenever the admin isn't the focused tab — including when
// it's closed, as long as the browser itself runs.
//
// Browser-only; the Firebase SDK is imported dynamically so it never ends
// up in a server bundle.

// "active": pushed to this browser, also with the admin closed. "local":
// allowed, but this browser can't receive push (private window, FCM not
// supported): the bell raises them itself, only while the admin is open.
export type DesktopPushState = "unsupported" | "default" | "denied" | "active" | "local" | "error";

const TOKEN_KEY = "admin_push_token";
const SW_URL = "/firebase-messaging-sw.js";

export function desktopNotificationsSupported(): boolean {
  return typeof window !== "undefined" && "Notification" in window && "serviceWorker" in navigator;
}

/** What the browser already decided, without asking anything. */
export function currentPermission(): DesktopPushState {
  if (!desktopNotificationsSupported()) return "unsupported";
  if (Notification.permission === "denied") return "denied";
  if (Notification.permission === "default") return "default";
  return "active";
}

async function messagingInstance() {
  const { initializeApp, getApps, getApp } = await import("firebase/app");
  const { getMessaging, isSupported } = await import("firebase/messaging");
  if (!(await isSupported())) return null;
  const app = getApps().length ? getApp() : initializeApp(firebaseConfig);
  return getMessaging(app);
}

/**
 * Asks for the permission if not decided yet (must then be called from a
 * click), and registers this browser for push.
 */
export async function enableDesktopPush(): Promise<DesktopPushState> {
  if (!desktopNotificationsSupported()) return "unsupported";

  try {
    const permission =
      Notification.permission === "default" ? await Notification.requestPermission() : Notification.permission;
    if (permission === "denied") return "denied";
    if (permission !== "granted") return "default";

  } catch (error) {
    console.error("Desktop notifications permission failed", error);
    return "error";
  }

  return (await registerPushToken()) ? "active" : "local";
}

/**
 * True once this browser's push token is registered with the backend.
 * Never throws. The service worker is registered either way: it also shows
 * the bell's own notifications (showLocalNotification) and handles clicks.
 */
export async function registerPushToken(): Promise<boolean> {
  try {
    const registration = await navigator.serviceWorker.register(SW_URL);
    await navigator.serviceWorker.ready;

    const messaging = await messagingInstance();
    if (!messaging) return false;

    const { getToken } = await import("firebase/messaging");
    const token = await getToken(messaging, { vapidKey: FIREBASE_VAPID_KEY, serviceWorkerRegistration: registration });
    if (!token) return false;

    await apiFetch("/admin/device-tokens", { method: "POST", body: JSON.stringify({ token }) });
    window.localStorage.setItem(TOKEN_KEY, token);
    return true;
  } catch (error) {
    console.warn("Push unavailable on this browser, alerts shown only while the admin is open", error);
    return false;
  }
}

/** Called on logout: a signed-out browser must stop receiving the team's alerts. */
export async function unregisterPushToken(): Promise<void> {
  if (typeof window === "undefined") return;
  const token = window.localStorage.getItem(TOKEN_KEY);
  if (!token) return;
  window.localStorage.removeItem(TOKEN_KEY);
  try {
    await apiFetch("/admin/device-tokens", { method: "DELETE", body: JSON.stringify({ token }) });
  } catch {
    // Best effort: the token is pruned anyway once FCM reports it stale.
  }
}

/**
 * While the admin is the focused tab, FCM hands messages to the page
 * instead of the service worker: calls `onAlert` so the bell refreshes
 * (and rings) right away instead of at its next poll.
 */
export async function onForegroundPush(onAlert: () => void): Promise<() => void> {
  const messaging = await messagingInstance().catch(() => null);
  if (!messaging) return () => {};
  const { onMessage } = await import("firebase/messaging");
  return onMessage(messaging, () => onAlert());
}

/** For the "Tester" button and browsers without push: a local OS notification. */
export async function showLocalNotification(title: string, body: string, link: string): Promise<void> {
  if (!desktopNotificationsSupported() || Notification.permission !== "granted") return;
  const registration = await navigator.serviceWorker.getRegistration(SW_URL);
  if (registration) {
    await registration.showNotification(title, {
      body,
      icon: "/notification-icon.png",
      tag: `local-${Date.now()}`,
      data: { link },
    });
    return;
  }
  const notification = new Notification(title, { body, icon: "/notification-icon.png" });
  notification.onclick = () => {
    window.focus();
    window.location.href = link;
  };
}
