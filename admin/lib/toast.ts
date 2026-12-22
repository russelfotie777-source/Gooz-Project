// Small confirmation messages ("Enregistré avec succès.") shown in the corner
// by components/toast-host.tsx, which the dashboard layout mounts once.
// Callable from anywhere, including lib/api.ts; does nothing when no host is
// mounted (e.g. on the login page).

export type ToastTone = "success" | "error";
export type ToastInput = { title: string; message?: string; tone?: ToastTone };

let showToastInHost: ((toast: ToastInput) => void) | null = null;

export function registerToastHost(show: (toast: ToastInput) => void): () => void {
  showToastInHost = show;
  return () => {
    if (showToastInHost === show) showToastInHost = null;
  };
}

export function showToast(title: string, message?: string, tone: ToastTone = "success"): void {
  showToastInHost?.({ title, message, tone });
}
