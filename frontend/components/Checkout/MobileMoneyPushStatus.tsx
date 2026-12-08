"use client";

import { useEffect, useRef, useState } from "react";
import { ApiValidationError, PendingPaymentConflictError, refreshOrderPayment } from "@/lib/api";
import { getSession } from "@/lib/auth";
import { formatMomoNumber, isValidMomoPhone, normalizePhone, toMomoNumber } from "@/lib/checkoutValidation";
import { useDictionary } from "@/lib/i18n/I18nProvider";
import { useLocaleRouter } from "@/lib/i18n/useLocaleRouter";
import { formatPrice } from "@/lib/pricing";
import type { Order, PendingPaymentInfo } from "@/lib/types";
import PendingPaymentDialog from "./PendingPaymentDialog";
import styles from "./CheckoutConfirmationStep.module.css";

interface MobileMoneyPushStatusProps {
  order: Order;
  /** Called with every fresh copy of the order — the parent switches to
   *  the success screen once the payment is "payé". */
  onOrderChange: (order: Order) => void;
}

const POLL_INTERVAL_MS = 5000;
// Polling goes on this long after a new prompt becomes possible — then the
// shopper checks again by hand (or sends a new one).
const POLL_GRACE_MS = 60_000;

function localPhone(phone: string | null | undefined): string {
  const digits = (phone ?? "").replace(/\D/g, "");
  return digits.length > 9 ? digits.slice(-9) : digits;
}

/** 194 000 ms → "3:14" */
function formatCountdown(ms: number): string {
  const seconds = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

// Campay mobile money: the payment request is pushed straight to the
// shopper's phone (they approve it with their PIN) — no redirect, they stay
// right here. This screen waits for that confirmation, polling
// PaymentController::refresh (which re-reads the status from Campay — the
// webhook may also have already updated it), and lets them send the prompt
// again:
//  - to the same number, once the previous one can no longer be validated
//    (payment.retry_available_at, counted down here — the backend refuses
//    earlier: the shopper could validate both and pay twice);
//  - to another number at any time (a typo is the usual reason), after
//    being warned the first one is still valid (PendingPaymentDialog).
export default function MobileMoneyPushStatus({ order, onOrderChange }: MobileMoneyPushStatusProps) {
  const dict = useDictionary();
  const router = useLocaleRouter();
  const payment = order.payment;
  const [now, setNow] = useState(() => Date.now());
  const [phone, setPhone] = useState(localPhone(payment.payment_phone ?? order.shipping_phone));
  const [editingPhone, setEditingPhone] = useState(false);
  const [sending, setSending] = useState(false);
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [conflict, setConflict] = useState<PendingPaymentInfo | null>(null);
  // Bumped after every check, failed or not, so polling goes on either way.
  const [polls, setPolls] = useState(0);
  const inFlight = useRef(false);

  const started = Boolean(payment.transaction_reference);
  const failed = payment.payment_status === "échoué";
  const retryAt = payment.retry_available_at ? new Date(payment.retry_available_at).getTime() : null;
  // Sent, but its answer never came back: it may be on the phone.
  const unconfirmed = !started && payment.payment_status === "en_attente" && retryAt !== null;
  const pending = (started || unconfirmed) && payment.payment_status === "en_attente";
  const waiting = pending && retryAt !== null && now < retryAt;
  const timedOut = pending && !waiting;
  const keepPolling = pending && (retryAt === null ? false : now < retryAt + POLL_GRACE_MS);
  const typedNumber = toMomoNumber(phone);
  const otherNumber = typedNumber !== null && typedNumber !== toMomoNumber(payment.payment_phone ?? "");
  // Same number while the previous prompt can still be validated: wait.
  const resendLocked = waiting && !otherNumber;

  // Countdown tick, only while something is counting down.
  useEffect(() => {
    if (!waiting) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [waiting]);

  async function check() {
    const session = getSession();
    if (!session) {
      router.replace("/connexion");
      return;
    }
    if (inFlight.current) return;
    inFlight.current = true;
    try {
      onOrderChange(await refreshOrderPayment(session.token, order.order_reference));
    } catch {
      // A failed check isn't a failed payment — the next tick tries again.
    } finally {
      inFlight.current = false;
      setNow(Date.now());
      setPolls((n) => n + 1);
    }
  }

  // Polls while the payment is pending, a little past the countdown.
  useEffect(() => {
    if (!keepPolling) return;
    const timer = setTimeout(check, POLL_INTERVAL_MS);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [keepPolling, polls]);

  async function checkAgain() {
    setChecking(true);
    await check();
    setChecking(false);
  }

  async function resend(replacePending = false) {
    const session = getSession();
    if (!session) {
      router.replace("/connexion");
      return;
    }
    if (!isValidMomoPhone(phone)) {
      setError(dict.checkout.invalidMomoNumber);
      return;
    }

    setSending(true);
    setError(null);
    try {
      const updated = await refreshOrderPayment(
        session.token,
        order.order_reference,
        true,
        normalizePhone(phone),
        replacePending
      );
      setConflict(null);
      setEditingPhone(false);
      setNow(Date.now());
      onOrderChange(updated);
    } catch (err) {
      if (err instanceof PendingPaymentConflictError) {
        setConflict(err.pending);
      } else {
        setConflict(null);
        setError(
          err instanceof ApiValidationError
            ? (Object.values(err.errors)[0]?.[0] ?? err.message)
            : dict.checkout.push.resendError
        );
      }
    } finally {
      setSending(false);
    }
  }

  const showPhoneField = editingPhone || failed || (!started && !unconfirmed);

  const title = failed
    ? dict.checkout.push.failedTitle
    : !started && !unconfirmed
      ? dict.checkout.push.notStartedTitle
      : timedOut
        ? dict.checkout.push.timeoutTitle
        : dict.checkout.push.title;

  const subtitle = failed
    ? dict.checkout.push.failedSubtitle
    : !started
      ? (payment.initiation_error ?? dict.checkout.push.failedSubtitle)
      : timedOut
        ? dict.checkout.push.timeoutSubtitle
        : dict.checkout.push.subtitle(formatPrice(payment.amount), formatMomoNumber(payment.payment_phone));

  return (
    <div className={styles.page}>
      <h1 className={styles.title}>{title}</h1>
      <p className={styles.subtitle}>{subtitle}</p>

      {waiting && (
        <div className={styles.pushWaiting} role="status">
          <span className={styles.pushSpinner} aria-hidden="true" />
          {dict.checkout.push.waiting}
        </div>
      )}

      {/* Campay's own ussd_code text is in English — the codes themselves are fixed per operator. */}
      {pending && started && payment.ussd_code && <p className={styles.contact}>{dict.checkout.push.ussdHint}</p>}

      {showPhoneField && (
        <label className={styles.pushField}>
          <span>{dict.checkout.push.numberLabel}</span>
          <input
            type="tel"
            inputMode="tel"
            autoComplete="tel"
            value={phone}
            onChange={(e) => {
              setPhone(e.target.value);
              setError(null);
            }}
            className={styles.pushInput}
            aria-invalid={phone.trim() !== "" && !isValidMomoPhone(phone)}
          />
        </label>
      )}

      {error && <p className={styles.pushError}>{error}</p>}

      {timedOut && (
        <button type="button" className={styles.homeButton} onClick={checkAgain} disabled={checking}>
          {checking ? dict.checkout.push.sending : dict.checkout.push.checkAgain}
        </button>
      )}

      <button
        type="button"
        className={waiting ? styles.pushSecondaryButton : styles.homeButton}
        onClick={() => resend()}
        disabled={sending || resendLocked}
        style={timedOut ? { marginTop: 12 } : undefined}
      >
        {sending
          ? dict.checkout.push.sending
          : resendLocked && retryAt !== null
            ? dict.checkout.push.resendIn(formatCountdown(retryAt - now))
            : dict.checkout.push.resend}
      </button>

      {resendLocked && <p className={styles.contact}>{dict.checkout.push.resendWaitHint}</p>}

      {pending && !showPhoneField && (
        <button type="button" className={styles.pushLink} onClick={() => setEditingPhone(true)}>
          {dict.checkout.push.changeNumber}
        </button>
      )}

      <PendingPaymentDialog
        pending={conflict}
        mode="newNumber"
        newPhone={typedNumber ?? phone}
        busy={sending}
        onKeep={() => setConflict(null)}
        onAbandon={() => resend(true)}
      />
    </div>
  );
}
