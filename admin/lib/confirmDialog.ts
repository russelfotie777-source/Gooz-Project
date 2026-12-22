// Asks the admin to confirm an action in the admin's own dialog (see
// components/confirm-dialog.tsx, mounted once in the dashboard layout) and
// resolves to true when they confirm. Drop-in for window.confirm():
//   if (!(await confirmDialog("Supprimer ce produit ?"))) return;
// A first sentence ending in "?" becomes the dialog's title and the rest its
// explanation. Falls back to the browser's box if no dialog is mounted.

export type ConfirmRequest = { message: string; resolve: (confirmed: boolean) => void };

let showDialog: ((request: ConfirmRequest) => void) | null = null;

export function registerConfirmDialog(show: (request: ConfirmRequest) => void): () => void {
  showDialog = show;
  return () => {
    if (showDialog === show) showDialog = null;
  };
}

export function confirmDialog(message: string): Promise<boolean> {
  if (!showDialog) return Promise.resolve(window.confirm(message));
  const show = showDialog;
  return new Promise((resolve) => show({ message, resolve }));
}
