"use client";

import { useRef } from "react";
import { formatMomoNumber } from "@/lib/checkoutValidation";
import { useDictionary } from "@/lib/i18n/I18nProvider";
import { formatPrice } from "@/lib/pricing";
import type { PendingPaymentInfo } from "@/lib/types";
import { useModalA11y } from "@/lib/useModalA11y";
import styles from "./PendingPaymentDialog.module.css";

interface PendingPaymentDialogProps {
  /** The request still active — the dialog is open while set. */
  pending: PendingPaymentInfo | null;
  /** "checkout": a new order would replace that one; "newNumber": a new
   *  prompt would go to newPhone beside the one still on the phone. */
  mode?: "checkout" | "newNumber";
  newPhone?: string;
  busy?: boolean;
  onKeep: () => void;
  onAbandon: () => void;
}

// A payment request the shopper can still validate stands in the way of what
// they asked for (backend 409, see PendingPaymentConflictException). Neither
// done behind their back (they could validate both and pay twice) nor
// refused outright (the prompt may never have arrived, or gone to a wrong
// number): they choose, knowing what happens. Shared by both checkouts and
// the "confirm on your phone" screen. Styled after LogoutConfirmModal.
export default function PendingPaymentDialog({
  pending,
  mode = "checkout",
  newPhone,
  busy = false,
  onKeep,
  onAbandon,
}: PendingPaymentDialogProps) {
  const dict = useDictionary();
  const t = dict.checkout.pendingConflict;
  const modalRef = useRef<HTMLDivElement>(null);

  useModalA11y(Boolean(pending), busy ? undefined : onKeep, modalRef);

  if (!pending) return null;

  const amount = formatPrice(pending.amount);
  const phone = formatMomoNumber(pending.payment_phone);
  const newNumber = mode === "newNumber";

  const body = newNumber
    ? t.newNumberBody(phone, formatMomoNumber(newPhone))
    : pending.flow === "push" && pending.payment_phone
      ? t.body(amount, phone, pending.order_reference)
      : t.bodyRedirect(amount, pending.order_reference);

  return (
    <div className={styles.overlay} onClick={busy ? undefined : onKeep}>
      <div
        ref={modalRef}
        className={styles.modal}
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-labelledby="pending-payment-title"
        aria-describedby="pending-payment-body"
        tabIndex={-1}
      >
        <h2 id="pending-payment-title" className={styles.title}>
          {newNumber ? t.newNumberTitle : t.title}
        </h2>
        <p id="pending-payment-body" className={styles.text}>
          {body}
        </p>
        {!newNumber && <p className={styles.warning}>{t.abandonWarning}</p>}

        <div className={styles.actions}>
          <button type="button" className={styles.keepButton} onClick={onKeep} disabled={busy}>
            {newNumber ? t.cancel : t.keep}
          </button>
          <button type="button" className={styles.abandonButton} onClick={onAbandon} disabled={busy}>
            {busy ? dict.checkout.push.sending : newNumber ? t.sendNew : t.abandon}
          </button>
        </div>
      </div>
    </div>
  );
}
