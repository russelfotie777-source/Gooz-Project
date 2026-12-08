import { afterEach, describe, expect, test, vi } from "vitest";
import { ApiValidationError, PendingPaymentConflictError, refreshOrderPayment } from "@/lib/api";
import { formatMomoNumber, isValidMomoPhone, toMomoNumber } from "@/lib/checkoutValidation";

describe("toMomoNumber", () => {
  test.each(["670000000", "6 70 00 00 00", "+237 670 00 00 00", "00237670000000", "237670000000", "670-00-00-00"])(
    "understands %s",
    (typed) => {
      expect(toMomoNumber(typed)).toBe("237670000000");
    }
  );

  test.each(["+33612345678", "12345678", "770000000", "2376700000001", ""])(
    "refuses %s rather than guessing a Cameroonian number",
    (typed) => {
      expect(toMomoNumber(typed)).toBeNull();
      expect(isValidMomoPhone(typed)).toBe(false);
    }
  );

  test("formats a stored number for display", () => {
    expect(formatMomoNumber("237699999999")).toBe("+237 699 99 99 99");
  });
});

describe("refreshOrderPayment", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  function respond(status: number, body: unknown) {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } }))
    );
  }

  test("a payment request still active comes back as a choice, not an error", async () => {
    respond(409, {
      message: "Une demande de paiement est encore active pour votre commande ORD-1.",
      code: "pending_payment_in_progress",
      pending_payment: {
        order_reference: "ORD-1",
        amount: 5000,
        payment_method: "mobile_money",
        provider: "campay",
        flow: "push",
        payment_phone: "237699999999",
        retry_available_at: "2026-12-03T10:05:00+00:00",
      },
    });

    const error = await refreshOrderPayment("token", "ORD-1", true, "677777777").catch((e) => e);

    expect(error).toBeInstanceOf(PendingPaymentConflictError);
    expect(error.status).toBe(409);
    expect(error.pending.payment_phone).toBe("237699999999");
  });

  test("other refusals stay plain validation errors", async () => {
    respond(422, { message: "Numéro invalide", errors: { payment_phone: ["Numéro invalide"] } });

    const error = await refreshOrderPayment("token", "ORD-1", true, "123").catch((e) => e);

    expect(error).toBeInstanceOf(ApiValidationError);
    expect(error).not.toBeInstanceOf(PendingPaymentConflictError);
  });

  test("the go-ahead to abandon the earlier request is sent", async () => {
    respond(200, { data: { payment: { amount: "5000" }, items: [], total_amount: "5000", discount_amount: "0", delivery_fees: "0", shipping_latitude: null, shipping_longitude: null, warehouse: null } });

    await refreshOrderPayment("token", "ORD-1", true, "677777777", true);

    const [, init] = vi.mocked(fetch).mock.calls[0];
    expect(JSON.parse(String(init?.body))).toEqual({ force: true, payment_phone: "677777777", replace_pending: true });
  });
});
