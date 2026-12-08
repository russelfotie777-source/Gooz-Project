// Mirrors the backend's shipping_phone rule (CheckoutRequest: regex:/^\+?[0-9]{8,15}$/).
// Spaces/dashes are stripped first since the field's own placeholder
// ("677 47 22 14") encourages typing them, and the backend rejects that
// raw input with a validation error at the very last step of checkout.
export function normalizePhone(value: string): string {
  return value.replace(/[\s-]/g, "");
}

export function isValidPhone(value: string): boolean {
  return /^\+?[0-9]{8,15}$/.test(normalizePhone(value));
}

export function isValidEmail(value: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim());
}

// A Cameroonian mobile money number (MTN, Orange): 9 digits starting with 6,
// however it's typed ("6 70 00 00 00", "+237670000000", "00237670000000").
// Same rule as the backend's MobileMoneyNumber: anything else is refused
// rather than guessed at — the payment request would go to someone else.
export function toMomoNumber(value: string): string | null {
  let digits = value.replace(/\D+/g, "");
  if (digits.startsWith("00")) digits = digits.slice(2);
  if (digits.length === 12 && digits.startsWith("237")) digits = digits.slice(3);
  return /^6\d{8}$/.test(digits) ? `237${digits}` : null;
}

export function isValidMomoPhone(value: string): boolean {
  return toMomoNumber(value) !== null;
}

/** "237670000000" → "+237 670 00 00 00" (anything else is shown as given). */
export function formatMomoNumber(phone: string | null | undefined): string {
  const digits = (phone ?? "").replace(/\D/g, "");
  const local = digits.length > 9 ? digits.slice(-9) : digits;
  if (local.length !== 9) return phone ?? "";
  return `+237 ${local.slice(0, 3)} ${local.slice(3, 5)} ${local.slice(5, 7)} ${local.slice(7)}`;
}
