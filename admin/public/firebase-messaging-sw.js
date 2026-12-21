// Admin service worker: shows the team's alerts (new order, review to
// moderate, ticket, payment incident, low stock) as OS notifications when
// the admin isn't the focused tab, or isn't open at all. Registered by
// lib/alerts/push.ts. The backend sends data-only messages (see
// SendStaffPushJob) so this file decides what the notification looks like
// and which admin page a click opens.

// Before Firebase's own scripts, so this handler runs for our notifications.
self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const link = (event.notification.data && event.notification.data.link) || "/dashboard";
  const url = new URL(link, self.location.origin).href;

  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((clients) => {
      for (const client of clients) {
        if (new URL(client.url).origin === self.location.origin && "focus" in client) {
          // The open admin tab navigates itself (client-side, no reload).
          client.postMessage({ type: "admin-alert-open", link });
          return client.focus();
        }
      }
      return self.clients.openWindow(url);
    })
  );
});

importScripts("https://www.gstatic.com/firebasejs/12.17.1/firebase-app-compat.js");
importScripts("https://www.gstatic.com/firebasejs/12.17.1/firebase-messaging-compat.js");

// Same public Web app config as lib/firebase.ts (a static file can't import
// it). Not a secret: it ships in every client bundle that talks to Firebase.
firebase.initializeApp({
  apiKey: "AIzaSyCYmmBzE0Ao8pmRkA5MWrEMl9KjXf9WmmM",
  authDomain: "shopitechmessage.firebaseapp.com",
  projectId: "shopitechmessage",
  storageBucket: "shopitechmessage.firebasestorage.app",
  messagingSenderId: "590203958596",
  appId: "1:590203958596:web:0c369225620c9f1d0cd311",
});

firebase.messaging().onBackgroundMessage((payload) => {
  const data = payload.data || {};
  return self.registration.showNotification(data.title || "Shopitech Admin", {
    body: data.body || "",
    icon: "/notification-icon.png",
    badge: "/notification-icon.png",
    // One OS notification per alert, even several of the same kind.
    tag: `${data.type || "alert"}-${Date.now()}`,
    data: { link: data.link || "/dashboard" },
  });
});

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));
