"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { ChevronDown, LogOut, Menu, Search, X } from "lucide-react";
import { apiFetch, clearToken } from "@/lib/api";
import { LogoWordmark } from "@/components/logo";
import { NotificationBell } from "@/components/notification-bell";
import { CommandPalette, isMacPlatform } from "@/components/command-palette";
import { ConfirmDialogHost } from "@/components/confirm-dialog";
import { ToastHost } from "@/components/toast-host";
import { unregisterPushToken } from "@/lib/alerts/push";
import { findActiveNavItem, NAV_SECTIONS, visibleNavSections } from "@/lib/nav";
import { canAccessAdminPanel } from "@/lib/roles";

export default function DashboardLayout({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const [checking, setChecking] = useState(true);
  const [permissions, setPermissions] = useState<string[]>([]);
  // Phones/tablets: the sidebar is a drawer opened from the top bar. It is
  // tied to the page it was opened on, so following a link closes it.
  const [navOpenedAt, setNavOpenedAt] = useState<string | null>(null);
  const mobileNavOpen = navOpenedAt === pathname;
  const setMobileNavOpen = (open: boolean) => setNavOpenedAt(open ? pathname : null);
  const isDesktop = useIsDesktop();
  const [paletteOpen, setPaletteOpen] = useState(false);

  // Ctrl + K (⌘ + K on Mac) opens the page search from anywhere.
  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setPaletteOpen((open) => !open);
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);
  const [openSections, setOpenSections] = useState<Record<string, boolean>>(() =>
    Object.fromEntries(NAV_SECTIONS.map((s) => [s.title, true]))
  );

  useEffect(() => {
    let cancelled = false;

    function checkMe() {
      apiFetch<{ data: { id: number; role: string; permissions?: string[] } }>("/me")
        .then(({ data: user }) => {
          if (cancelled) return;
          if (!canAccessAdminPanel(user.role)) {
            clearToken();
            router.replace("/login");
            return;
          }
          setPermissions(user.permissions ?? []);
          setChecking(false);
        })
        .catch(() => {
          if (cancelled) return;
          clearToken();
          router.replace("/login");
        });
    }

    checkMe();

    return () => {
      cancelled = true;
    };
  }, [router]);

  async function handleLogout() {
    try {
      // Before /logout: removing the push token needs the session.
      await unregisterPushToken();
      await apiFetch("/logout", { method: "POST" });
    } finally {
      clearToken();
      router.replace("/login");
    }
  }

  const visibleSections = useMemo(() => visibleNavSections(permissions), [permissions]);
  const activeItem = findActiveNavItem(pathname, visibleSections);
  const activeHref = activeItem?.href;

  // A distinct browser-tab title per page ("Commandes · Shopitech Admin"),
  // so several open tabs can be told apart.
  const pageTitle = activeItem ? `${activeItem.label} · Shopitech Admin` : "Shopitech Admin";
  useEffect(() => {
    document.title = pageTitle;
  }, [pageTitle, pathname]);

  if (checking) {
    return (
      <div className="flex min-h-screen flex-1 items-center justify-center bg-[#0b0d12]">
        <div className="flex flex-col items-center gap-3">
          <div className="h-8 w-8 animate-spin rounded-full border-2 border-white/10 border-t-brand-orange" />
          <p className="text-sm text-white/40">Vérification de la session...</p>
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-dvh flex-1 overflow-hidden bg-[#0b0d12]">
      {mobileNavOpen && (
        <div
          className="fixed inset-0 z-40 bg-black/60 lg:hidden"
          onClick={() => setMobileNavOpen(false)}
          aria-hidden="true"
        />
      )}

      <aside
        className={`fixed inset-y-0 left-0 z-50 flex h-dvh w-64 shrink-0 flex-col border-r border-white/5 bg-[#0b0d12] transition-transform duration-200 lg:static lg:translate-x-0 ${
          mobileNavOpen ? "translate-x-0" : "-translate-x-full"
        }`}
      >
        <div className="flex shrink-0 items-center justify-between border-b border-white/5 px-5 py-4">
          <LogoWordmark className="text-white" />
          {isDesktop ? (
            <NotificationBell />
          ) : (
            <button
              type="button"
              onClick={() => setMobileNavOpen(false)}
              aria-label="Fermer le menu"
              className="rounded-lg p-2 text-white/50 hover:bg-white/5 hover:text-white"
            >
              <X className="h-5 w-5" />
            </button>
          )}
        </div>
        <div className="shrink-0 px-3 pt-4">
          <button
            type="button"
            onClick={() => setPaletteOpen(true)}
            className="flex w-full items-center gap-2.5 rounded-lg border border-white/10 bg-white/[0.03] px-3 py-2 text-left text-sm text-white/40 transition-colors hover:border-white/20 hover:text-white/70"
          >
            <Search className="h-4 w-4 shrink-0" />
            <span className="flex-1 truncate">Rechercher une page</span>
            <kbd className="hidden rounded border border-white/10 px-1.5 py-0.5 text-[10px] lg:block">
              {isMacPlatform() ? "⌘K" : "Ctrl K"}
            </kbd>
          </button>
        </div>

        <nav className="flex-1 overflow-y-auto px-3 py-5">
          {visibleSections.map((section) => {
            const isOpen = openSections[section.title];
            return (
              <div key={section.title} className="mb-6 last:mb-0">
                {section.title !== "Tableau de bord" && (
                  <button
                    onClick={() =>
                      setOpenSections((prev) => ({ ...prev, [section.title]: !prev[section.title] }))
                    }
                    className="mb-1 flex w-full items-center justify-between px-3 py-2 text-xs font-semibold uppercase tracking-wider text-white/30 transition-colors hover:text-white/50"
                  >
                    {section.title}
                    <ChevronDown
                      className={`h-3.5 w-3.5 transition-transform ${isOpen ? "" : "-rotate-90"}`}
                    />
                  </button>
                )}

                {isOpen && (
                  <ul className="flex flex-col gap-1">
                    {section.items.map((item) => {
                      const isActive = item.href === activeHref;
                      const Icon = item.icon;
                      return (
                        <li key={item.href}>
                          <Link
                            href={item.href}
                            className={`group flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors ${
                              isActive
                                ? "bg-brand-orange text-white shadow-lg shadow-brand-orange/20"
                                : "text-white/50 hover:bg-white/5 hover:text-white"
                            }`}
                          >
                            <Icon
                              className={`h-4 w-4 shrink-0 ${
                                isActive ? "text-white" : "text-white/40 group-hover:text-white/80"
                              }`}
                            />
                            <span className="truncate">{item.label}</span>
                          </Link>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            );
          })}
        </nav>

        <div className="shrink-0 border-t border-white/5 p-3">
          <button
            onClick={handleLogout}
            className="flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left text-sm font-medium text-white/50 transition-colors hover:bg-red-500/10 hover:text-red-400"
          >
            <LogOut className="h-4 w-4" />
            Déconnexion
          </button>
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex shrink-0 items-center justify-between gap-3 border-b border-white/5 px-3 py-2.5 lg:hidden">
          <button
            type="button"
            onClick={() => setMobileNavOpen(true)}
            aria-label="Ouvrir le menu"
            className="rounded-lg p-2 text-white/70 hover:bg-white/5 hover:text-white"
          >
            <Menu className="h-5 w-5" />
          </button>
          <LogoWordmark className="text-white" />
          {!isDesktop ? <NotificationBell /> : <span className="w-9" />}
        </header>

        <main className="min-w-0 flex-1 overflow-y-auto p-4 lg:p-8">{children}</main>
      </div>

      {paletteOpen && <CommandPalette sections={visibleSections} onClose={() => setPaletteOpen(false)} />}
      <ConfirmDialogHost />
      <ToastHost />
    </div>
  );
}

// The notification bell polls and plays sounds, so it must be mounted once:
// in the sidebar on desktop, in the top bar on smaller screens.
function useIsDesktop(): boolean {
  const [isDesktop, setIsDesktop] = useState(true);

  useEffect(() => {
    const query = window.matchMedia("(min-width: 1024px)");
    const update = () => setIsDesktop(query.matches);
    update();
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);

  return isDesktop;
}
