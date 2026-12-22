"use client";

import { useCallback, useState } from "react";
import { useSearchParams } from "next/navigation";

/**
 * Writes query-string changes into the current URL straight away (null or ""
 * removes the key). Uses history.replaceState, which Next.js keeps in sync
 * with useSearchParams: unlike router.replace it is synchronous, so two
 * changes made in the same click (reset the page AND set a filter) both stick
 * instead of the second one overwriting the first with a stale URL.
 */
export function replaceQuery(changes: Record<string, string | null>): void {
  const params = new URLSearchParams(window.location.search);
  for (const [key, value] of Object.entries(changes)) {
    if (value === null || value === "") params.delete(key);
    else params.set(key, value);
  }
  const query = params.toString();
  window.history.replaceState(null, "", query ? `${window.location.pathname}?${query}` : window.location.pathname);
}

/**
 * A list filter (search text, status…) that also lives in the URL, so it is
 * still applied when coming back to the list from an item's page or after a
 * refresh. Same shape as useState; the input stays driven by local state so
 * typing is never slowed down by the URL update. Changing a filter also
 * drops ?page, since page 3 of the old results means nothing for the new ones.
 */
export function useUrlState(key: string, defaultValue = ""): [string, (value: string) => void] {
  const searchParams = useSearchParams();
  const [value, setValue] = useState(() => searchParams.get(key) ?? defaultValue);

  const update = useCallback(
    (next: string) => {
      setValue(next);
      replaceQuery({ [key]: next === defaultValue ? null : next, page: null });
    },
    [key, defaultValue]
  );

  return [value, update];
}
