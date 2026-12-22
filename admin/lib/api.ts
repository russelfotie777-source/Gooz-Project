import { showToast } from "@/lib/toast";

const API_BASE_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8000/api/v1";

export const TOKEN_COOKIE = "admin_token";

export function getToken(): string | null {
  if (typeof document === "undefined") return null;

  const match = document.cookie.match(new RegExp(`(?:^|; )${TOKEN_COOKIE}=([^;]*)`));
  return match ? decodeURIComponent(match[1]) : null;
}

export function setToken(token: string): void {
  // Not httpOnly since it's set from client JS after login — acceptable for an
  // internal admin tool, but a hardened setup would issue this via a Route
  // Handler that proxies the login call and sets an httpOnly cookie instead.
  document.cookie = `${TOKEN_COOKIE}=${encodeURIComponent(token)}; path=/; max-age=${60 * 60 * 24 * 7}; samesite=lax`;
}

export function clearToken(): void {
  document.cookie = `${TOKEN_COOKIE}=; path=/; max-age=0`;
}

let redirectingToLogin = false;

/**
 * The token expired or was revoked while the admin was working: every call
 * would now fail with "Impossible de charger…". Send them to the login page
 * once instead, remembering where they were so they land back there.
 */
function handleExpiredSession(): void {
  if (typeof window === "undefined" || redirectingToLogin) return;
  if (window.location.pathname.startsWith("/login")) return;

  redirectingToLogin = true;
  clearToken();
  const next = window.location.pathname + window.location.search;
  window.location.replace(`/login?expired=1&next=${encodeURIComponent(next)}`);
}

export type Paginated<T> = {
  data: T[];
  meta: { current_page: number; last_page: number; per_page: number; total: number };
};

export class ApiError extends Error {
  status: number;
  errors?: Record<string, string[]>;

  constructor(status: number, message: string, errors?: Record<string, string[]>) {
    super(message);
    this.status = status;
    this.errors = errors;
  }
}

// Requests that change nothing the admin asked for (alert read marks, push
// tokens, session) or that report their own result on the page.
const SILENT_PATHS = /^\/(login|logout)\b|^\/admin\/(alerts|device-tokens)\b|\/payment\/refresh$|\/payment-settings\/test$/;

function successMessage(method: string, path: string): string {
  if (method === "DELETE") return "Suppression effectuée.";
  if (path.endsWith("/cancel")) return "Annulation effectuée.";
  if (path === "/admin/notifications") return "Notification envoyée.";
  return "Enregistré avec succès.";
}

export async function apiFetch<T>(
  path: string,
  options: RequestInit & {
    auth?: boolean;
    /** Confirmation shown after a successful change: a custom text, or false for none. */
    toast?: string | false;
  } = {}
): Promise<T> {
  const { auth = true, toast, headers, ...rest } = options;

  const finalHeaders = new Headers(headers);
  finalHeaders.set("Accept", "application/json");
  if (!(rest.body instanceof FormData)) {
    finalHeaders.set("Content-Type", "application/json");
  }

  if (auth) {
    const token = getToken();
    if (token) finalHeaders.set("Authorization", `Bearer ${token}`);
  }

  const response = await fetch(`${API_BASE_URL}${path}`, {
    ...rest,
    headers: finalHeaders,
  });

  if (response.status === 401 && auth) {
    handleExpiredSession();
  }

  const data = response.status === 204 ? null : await response.json().catch(() => null);

  if (!response.ok) {
    throw new ApiError(
      response.status,
      data?.message ?? "Une erreur est survenue.",
      data?.errors
    );
  }

  // Every successful save/delete gets a visible confirmation.
  const method = (rest.method ?? "GET").toUpperCase();
  if (method !== "GET" && auth && toast !== false && !SILENT_PATHS.test(path)) {
    showToast(typeof toast === "string" ? toast : successMessage(method, path));
  }

  return (response.status === 204 ? undefined : data) as T;
}

/**
 * Downloads an authenticated file (the API needs the Bearer token, so a
 * plain <a href download> can't be used) and hands it to the browser as a
 * file save. The filename comes from the response's Content-Disposition,
 * falling back to `fallbackName`.
 */
export async function apiDownload(path: string, fallbackName: string): Promise<void> {
  const headers = new Headers({ Accept: "*/*" });
  const token = getToken();
  if (token) headers.set("Authorization", `Bearer ${token}`);

  const response = await fetch(`${API_BASE_URL}${path}`, { headers });
  if (response.status === 401) handleExpiredSession();
  if (!response.ok) {
    const data = await response.json().catch(() => null);
    throw new ApiError(response.status, data?.message ?? "Téléchargement impossible.");
  }

  const disposition = response.headers.get("Content-Disposition") ?? "";
  const match = disposition.match(/filename\*=UTF-8''([^;]+)|filename="?([^";]+)"?/i);
  const filename = match ? decodeURIComponent(match[1] ?? match[2]) : fallbackName;

  const url = URL.createObjectURL(await response.blob());
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
