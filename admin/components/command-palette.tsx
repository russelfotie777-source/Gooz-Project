"use client";

import { useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { CornerDownLeft, Search } from "lucide-react";
import type { NavSection } from "@/lib/nav";

// "Catégorie" matches "categorie", "CATEG"…
function normalize(text: string): string {
  return text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

export function isMacPlatform(): boolean {
  return typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
}

/**
 * Jump to any page of the menu by typing part of its name (or of its
 * section's name). Opened from the sidebar or with Ctrl/⌘ + K; mounted only
 * while open, so it always starts empty.
 */
export function CommandPalette({ sections, onClose }: { sections: NavSection[]; onClose: () => void }) {
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState(0);
  const listRef = useRef<HTMLUListElement>(null);

  const items = useMemo(
    () => sections.flatMap((section) => section.items.map((item) => ({ ...item, section: section.title }))),
    [sections]
  );

  const results = useMemo(() => {
    const q = normalize(query);
    if (!q) return items;
    const words = q.split(/\s+/);
    return items.filter((item) => {
      const haystack = normalize(`${item.label} ${item.section}`);
      return words.every((word) => haystack.includes(word));
    });
  }, [items, query]);

  function go(href: string) {
    onClose();
    router.push(href);
  }

  function move(delta: number) {
    if (results.length === 0) return;
    const next = (selected + delta + results.length) % results.length;
    setSelected(next);
    listRef.current?.children[next]?.scrollIntoView({ block: "nearest" });
  }

  function handleKeyDown(event: React.KeyboardEvent) {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      move(1);
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      move(-1);
    } else if (event.key === "Enter") {
      event.preventDefault();
      const item = results[selected];
      if (item) go(item.href);
    } else if (event.key === "Escape") {
      event.preventDefault();
      onClose();
    }
  }

  return (
    <div
      className="fixed inset-0 z-[60] flex items-start justify-center bg-black/60 px-3 pt-[12vh] backdrop-blur-sm"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Rechercher une page"
        className="flex max-h-[70vh] w-full max-w-lg flex-col overflow-hidden rounded-2xl border border-white/10 bg-[#12141c] text-white shadow-2xl animate-fade-in-up"
      >
        <div className="flex items-center gap-3 border-b border-white/5 px-4">
          <Search className="h-4 w-4 shrink-0 text-white/40" />
          <input
            autoFocus
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setSelected(0);
            }}
            onKeyDown={handleKeyDown}
            placeholder="Aller à une page… (commandes, produits, rapports)"
            aria-label="Nom de la page"
            className="w-full bg-transparent py-3.5 text-sm text-white outline-none placeholder:text-white/30"
          />
          <kbd className="hidden shrink-0 rounded border border-white/10 px-1.5 py-0.5 text-[10px] text-white/40 sm:block">
            Échap
          </kbd>
        </div>

        {results.length === 0 ? (
          <p className="px-4 py-8 text-center text-sm text-white/40">Aucune page ne correspond à « {query} ».</p>
        ) : (
          <ul ref={listRef} className="overflow-y-auto p-2">
            {results.map((item, index) => {
              const Icon = item.icon;
              const active = index === selected;
              return (
                <li key={item.href}>
                  <button
                    type="button"
                    onMouseMove={() => setSelected(index)}
                    onClick={() => go(item.href)}
                    className={`flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left text-sm ${
                      active ? "bg-brand-orange text-white" : "text-white/70"
                    }`}
                  >
                    <Icon className={`h-4 w-4 shrink-0 ${active ? "text-white" : "text-white/40"}`} />
                    <span className="flex-1 truncate">{item.label}</span>
                    <span className={`truncate text-xs ${active ? "text-white/80" : "text-white/30"}`}>
                      {item.section}
                    </span>
                    {active && <CornerDownLeft className="h-3.5 w-3.5 shrink-0 text-white/80" />}
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}
