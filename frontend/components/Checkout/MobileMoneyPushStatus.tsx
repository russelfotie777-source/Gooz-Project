"use client";

import { useEffect, useRef, useState } from "react";
import { ApiValidationError, refreshOrderPayment } from "@/lib/api";
import { getSession } from "@/lib/auth";
import { isValidPhone, normalizePhone } from "@/lib/checkoutValidation";
import { useDictionary } from "@/lib/i18n/I18nProvider";
import { useLocaleRouter } from "@/lib/i18n/useLocaleRouter";
import { formatPrice } from "@/lib/pricing";
import type { Order } from "@/lib/types";
import styles from "./CheckoutConfirmationStep.module.css";

interface MobileMoneyPushStatusProps {
  order: Order;
  /** Called with every fresh copy of the order — the parent switches to
   *  the success screen once the payment is "payé". */
  onOrderChange: (order: Order) => void;
}

// How long we keep checking on our own while the shopper confirms the
// prompt on their phone (operators usually answer within a minute).
const POLL_INTERVAL_MS = 5000;
const MAX_AUTO_CHECKS = 36; // 3 minutes

/** "237670000000" → "+237 670 00 00 00" */
function displayPhone(phone: string | null | undefined): string {
  const digits = (phone ?? "").replace(/\D/g, "");
  const local = digits.length > 9 ? digits.slice(-9) : digits;
  if (local.length !== 9) return phone ?? "";
  return `+237 ${local.slice(0, 3)} ${local.slice(3, 5)} ${local.slice(5, 7)} ${local.slice(7)}`;
}

function localPhone(phone: string | null | undefined): string {
  const digits = (phone ?? "").replace(/\D/g, "");
  return digits.length > 9 ? digits.slice(-9) : digits;
}

// Campay mobile money: the payment request is pushed straight to the
// shopper's phone (they approve it with their PIN) — no redirect, they stay
// right here. This screen waits for that confirmation, polling
// PaymentController::refresh (which re-reads the status from Campay —
// the webhook may also have already updated it), and lets them send the
// prompt again, possibly to another number, if it failed or never arrived.
export default function MobileMoneyPushStatus({ order, onOrderChange }: MobileMoneyPushStatusProps) {
  const dict = useDictionary();
  const router = useLocaleRouter();
  const payment = order.payment;
  const [checks, setChecks] = useState(0);
  const [phone, setPhone] = useState(localPhone(payment.payment_phone ?? order.shipping_phone));
  const [editingPhone, setEditingPhone] = useState(false);
  const [sending, setSending] = useState(false);
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inFlight = useRef(false);

  const started = Boolean(payment.transaction_reference);
  const failed = payment.payment_status === "échoué";
  const pending = started && payment.payment_status === "en_attente";
  const timedOut = pending && checks >= MAX_AUTO_CHECKS;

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
      setChecks((n) => n + 1);
    }
  }

  // Bounded auto-poll while the payment is genuinely pending.
  useEffect(() => {
    if (!pending || timedOut) return;
    const timer = setTimeout(check, POLL_INTERVAL_MS);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pending, timedOut, checks]);

  async function checkAgain() {
    setChecking(true);
    setChecks(0);
    await check();
    setChecking(false);
  }

  async function resend() {
    const session = getSession();
    if (!session) {
      router.replace("/connexion");
      return;
    }
    if (!isValidPhone(phone)) {
      setError(dict.checkout.invalidMomoNumber);
      return;
    }

    setSending(true);
    setError(null);
    try {
      const updated = await refreshOrderPayment(session.token, order.order_reference, true, normalizePhone(phone));
      setChecks(0);
      setEditingPhone(false);
      onOrderChange(updated);
    } catch (err) {
      setError(
        err instanceof ApiValidationError
          ? (Object.values(err.errors)[0]?.[0] ?? err.message)
          : dict.checkout.push.resendError
      );
    } finally {
      setSending(false);
    }
  }

  const showPhoneField = editingPhone || failed || !started;

  return (
    <div className={styles.page}>
      <h1 className={styles.title}>
        {!started
          ? dict.checkout.push.notStartedTitle
          : failed
            ? dict.checkout.push.failedTitle
            : timedOut
              ? dict.checkout.push.timeoutTitle
              : dict.checkout.push.title}
      </h1>

      <p className={styles.subtitle}>
        {!started
          ? (payment.initiation_error ?? dict.checkout.push.failedSubtitle)
          : failed
            ? dict.checkout.push.failedSubtitle
            : timedOut
              ? dict.checkout.push.timeoutSubtitle
              : dict.checkout.push.subtitle(formatPrice(payment.amount), displayPhone(payment.payment_phone))}
      </p>

      {pending && !timedOut && (
        <div className={styles.pushWaiting} role="status">
          <span className={styles.pushSpinner} aria-hidden="true" />
          {dict.checkout.push.waiting}
        </div>
      )}

      {/* Campay's own ussd_code text is in English — the codes themselves are fixed per operator. */}
      {pending && payment.ussd_code && <p className={styles.contact}>{dict.checkout.push.ussdHint}</p>}

      {showPhoneField && (
        <label className={styles.pushField}>
          <span>{dict.checkout.push.numberLabel}</span>
          <input
            type="tel"
            inputMode="tel"
            autoComplete="tel"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            className={styles.pushInput}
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
        className={pending && !timedOut ? styles.pushSecondaryButton : styles.homeButton}
        onClick={resend}
        disabled={sending}
        style={timedOut ? { marginTop: 12 } : undefined}
      >
        {sending ? dict.checkout.push.sending : dict.checkout.push.resend}
      </button>

      {pending && !showPhoneField && (
        <button type="button" className={styles.pushLink} onClick={() => setEditingPhone(true)}>
          {dict.checkout.push.changeNumber}
        </button>
      )}
    </div>
  );
}
