import { notFound } from "next/navigation";

// Where proxy.ts rewrites catalogue URLs it knows don't exist (removed
// product, unknown brand or category), with a real 404 status: this renders
// the site's own not-found page (app/[lang]/not-found.tsx) for them. See
// lib/catalogGuard.ts. Opened directly, proxy.ts answers 404 here too.
export default function NotFoundPage() {
  notFound();
}
