"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ChevronLeft, ChevronRight, Search, SlidersHorizontal } from "lucide-react";
import { apiFetch, Paginated } from "@/lib/api";
import { SkeletonRows } from "@/components/skeleton";
import { useUrlState } from "@/lib/urlState";
import { usePageParam } from "@/lib/usePageParam";

type AlertRow = {
  product_id: number;
  variant_id: number;
  product_name: string | null;
  variant_name: string | null;
  warehouse_name: string | null;
  quantity_available: number;
};

type AlertsResponse = Paginated<AlertRow> & { out_of_stock_total: number; threshold: number };

// Every variant at or under the low-stock threshold — including those that
// were never stocked anywhere, which the Stocks page (stock rows only) can't
// show. Each row links straight to a pre-filled stock adjustment.
export default function AlertesStockPage() {
  const [rows, setRows] = useState<AlertRow[] | null>(null);
  const [meta, setMeta] = useState<AlertsResponse["meta"] | null>(null);
  const [outOfStock, setOutOfStock] = useState(0);
  const [threshold, setThreshold] = useState<number | null>(null);
  const [page, setPage] = usePageParam();
  const [search, setSearch] = useUrlState("q");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const timeout = setTimeout(() => {
      const query = new URLSearchParams({ page: String(page), per_page: "25" });
      if (search) query.set("q", search);

      apiFetch<AlertsResponse>(`/admin/stats/low-stock?${query.toString()}`)
        .then((res) => {
          setRows(res.data);
          setMeta(res.meta);
          setOutOfStock(res.out_of_stock_total);
          setThreshold(res.threshold);
          setError(null);
        })
        .catch(() => setError("Impossible de charger les alertes de stock."));
    }, search ? 300 : 0);
    return () => clearTimeout(timeout);
  }, [page, search]);

  return (
    <div className="text-white">
      <div className="mb-4 flex items-center gap-1.5 text-xs text-white/40">
        <span>Stocks</span>
        <ChevronRight className="h-3 w-3" />
        <span>Alertes</span>
      </div>

      <div className="mb-6">
        <h1 className="text-2xl font-bold">Alertes de stock</h1>
        <p className="mt-1 text-sm text-white/40">
          Produits en rupture ou en stock faible{threshold !== null ? ` (${threshold} ou moins)` : ""}, tous
          emplacements confondus — y compris ceux qui n&apos;ont jamais été stockés.
        </p>
      </div>

      {error && (
        <p className="mb-4 rounded-lg border border-red-500/20 bg-red-500/10 px-4 py-3 text-sm text-red-300">
          {error}
        </p>
      )}

      <div className="rounded-2xl border border-white/5 bg-white/[0.03]">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/5 p-4">
          <p className="text-sm text-white/50">
            {meta ? `${meta.total} produit${meta.total > 1 ? "s" : ""}` : "…"}
            {outOfStock > 0 && <span className="text-red-400"> · {outOfStock} en rupture</span>}
          </p>
          <div className="relative w-full sm:w-auto">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-white/30" />
            <input
              value={search}
              onChange={(e) => {
                setPage(1);
                setSearch(e.target.value);
              }}
              placeholder="Produit, variante ou code-barres..."
              className="w-full sm:w-72 rounded-lg border border-white/10 bg-white/5 py-2 pl-10 pr-3 text-sm text-white outline-none placeholder:text-white/30 focus:border-brand-orange/60"
            />
          </div>
        </div>

        <div className="overflow-x-auto">
          <div className="overflow-x-auto">
          <table className="w-full table-fixed text-left text-sm">
            <colgroup>
              <col />
              <col className="w-48" />
              <col className="w-28" />
              <col className="w-32" />
            </colgroup>
            <thead>
              <tr className="border-b border-white/5 text-xs uppercase tracking-wide text-white/30">
                <th className="px-5 py-3 font-medium">Produit</th>
                <th className="px-5 py-3 font-medium">Emplacement</th>
                <th className="px-5 py-3 text-right font-medium">Stock</th>
                <th className="px-5 py-3 text-right font-medium">Action</th>
              </tr>
            </thead>
            <tbody>
              {rows === null && !error && <SkeletonRows columns={4} />}
              {rows?.map((row) => (
                <tr key={row.variant_id} className="border-b border-white/5 last:border-0 hover:bg-white/[0.02]">
                  <td className="px-5 py-3">
                    <span className="line-clamp-2 break-words text-white" title={row.product_name ?? undefined}>
                      {row.product_name ?? "—"}
                    </span>
                  </td>
                  <td className="truncate px-5 py-3 text-white/50" title={row.warehouse_name ?? undefined}>
                    {row.warehouse_name ?? "Jamais stocké"}
                  </td>
                  <td className="px-5 py-3 text-right">
                    <span
                      className={`rounded-md px-2 py-1 text-xs font-semibold ${
                        row.quantity_available <= 0
                          ? "bg-red-500/10 text-red-400"
                          : "bg-amber-500/10 text-amber-400"
                      }`}
                    >
                      {row.quantity_available <= 0 ? "Rupture" : row.quantity_available}
                    </span>
                  </td>
                  <td className="px-5 py-3 text-right">
                    <Link
                      href={`/dashboard/ajustement-stock/create?product_id=${row.product_id}&variant_id=${row.variant_id}`}
                      className="inline-flex items-center gap-1.5 text-sm font-medium text-brand-blue hover:underline"
                    >
                      <SlidersHorizontal className="h-3.5 w-3.5" />
                      Ajuster
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          </div>
        </div>

        {rows?.length === 0 && (
          <p className="px-5 py-10 text-center text-sm text-white/30">
            {search ? "Aucune alerte pour cette recherche." : "Aucun produit en stock faible."}
          </p>
        )}

        {meta && meta.last_page > 1 && (
          <div className="flex items-center justify-between border-t border-white/5 px-5 py-4">
            <p className="text-xs text-white/30">
              {meta.total} résultat{meta.total > 1 ? "s" : ""}
            </p>
            <div className="flex items-center gap-2">
              <button aria-label="Page précédente" title="Page précédente"
                onClick={() => setPage((p) => p - 1)}
                disabled={page <= 1}
                className="flex h-8 w-8 items-center justify-center rounded-lg border border-white/10 text-white/50 hover:bg-white/5 disabled:cursor-not-allowed disabled:opacity-30"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <span className="text-xs font-medium text-white/60">
                {meta.current_page} / {meta.last_page}
              </span>
              <button aria-label="Page suivante" title="Page suivante"
                onClick={() => setPage((p) => p + 1)}
                disabled={page >= meta.last_page}
                className="flex h-8 w-8 items-center justify-center rounded-lg border border-white/10 text-white/50 hover:bg-white/5 disabled:cursor-not-allowed disabled:opacity-30"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
