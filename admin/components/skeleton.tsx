// Grey animated placeholders shown while a page's data loads, in the shape of
// what is coming (table rows, a detail page), instead of a "Chargement…" line
// or an empty table.

const WIDTHS = ["w-3/4", "w-1/2", "w-2/3", "w-5/12", "w-1/3", "w-7/12"];

export function Skeleton({ className = "" }: { className?: string }) {
  return <div aria-hidden="true" className={`animate-pulse rounded-md bg-white/[0.06] ${className}`} />;
}

/** Placeholder rows for a table body while its rows are null (loading). */
export function SkeletonRows({ columns, rows = 6 }: { columns: number; rows?: number }) {
  return (
    <>
      {Array.from({ length: rows }, (_, row) => (
        <tr key={row} className="border-b border-white/5 last:border-0">
          {Array.from({ length: columns }, (_, col) => (
            <td key={col} className="px-5 py-4">
              <Skeleton className={`h-3.5 ${WIDTHS[(row + col) % WIDTHS.length]}`} />
            </td>
          ))}
        </tr>
      ))}
    </>
  );
}

/**
 * Placeholder for a detail or settings page: title, then a few cards. Pass
 * withTitle={false} when the page's real title is already on screen.
 */
export function PageSkeleton({ withTitle = true }: { withTitle?: boolean }) {
  return (
    <div role="status" aria-label="Chargement" className="flex flex-col gap-6">
      {withTitle && (
        <div className="flex flex-col gap-3">
          <Skeleton className="h-3 w-40" />
          <Skeleton className="h-7 w-64" />
        </div>
      )}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <div className="flex flex-col gap-4 rounded-2xl border border-white/5 bg-white/[0.03] p-6 lg:col-span-2">
          <Skeleton className="h-4 w-1/3" />
          <Skeleton className="h-3.5 w-full" />
          <Skeleton className="h-3.5 w-5/6" />
          <Skeleton className="h-3.5 w-2/3" />
          <Skeleton className="h-3.5 w-3/4" />
        </div>
        <div className="flex flex-col gap-4 rounded-2xl border border-white/5 bg-white/[0.03] p-6">
          <Skeleton className="h-4 w-1/2" />
          <Skeleton className="h-3.5 w-full" />
          <Skeleton className="h-3.5 w-2/3" />
        </div>
      </div>
    </div>
  );
}
