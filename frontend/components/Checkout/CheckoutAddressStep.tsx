"use client";

import { isValidEmail, isValidPhone } from "@/lib/checkoutValidation";
import { useDictionary } from "@/lib/i18n/I18nProvider";
import { useLocaleRouter } from "@/lib/i18n/useLocaleRouter";
import CheckoutMobileShell from "./CheckoutMobileShell";
import { useCheckout } from "./CheckoutContext";
import styles from "./CheckoutAddressStep.module.css";

export default function CheckoutAddressStep() {
  const dict = useDictionary();
  const router = useLocaleRouter();
  // Ville/quartier aren't asked here any more: they come at the delivery
  // step, only for home delivery (CheckoutDeliveryStep). A saved address
  // picked below still fills them in for that step.
  const { form, setForm, isAddressComplete, savedAddresses, applySavedAddress } = useCheckout();

  return (
    <CheckoutMobileShell
      step={1}
      continueLabel={dict.checkout.continueButton}
      continueDisabled={!isAddressComplete}
      onContinue={() => router.push("/checkout/livraison")}
    >
      <div className={styles.card}>
        <h1 className={styles.title}>{dict.checkout.addressTitle}</h1>

        {savedAddresses.length > 0 && (
          <div className={styles.savedAddresses}>
            <p className={styles.savedAddressesLabel}>{dict.checkout.savedAddressesLabel}</p>
            <div className={styles.savedAddressList}>
              {savedAddresses.map((address) => (
                <button
                  key={address.id}
                  type="button"
                  className={styles.savedAddressChip}
                  onClick={() => applySavedAddress(address.id)}
                >
                  <span className={styles.savedAddressChipLabel}>
                    {address.label || address.ville}
                    {address.is_default ? ` · ${dict.checkout.savedAddressDefaultBadge}` : ""}
                  </span>
                  <span className={styles.savedAddressChipDetail}>
                    {[address.address_line, address.quartier, address.ville].filter(Boolean).join(", ")}
                  </span>
                </button>
              ))}
            </div>
          </div>
        )}

        <label className={styles.field}>
          <span className={styles.label}>
            <span className={styles.required}>*</span>{dict.checkout.fullNameLabel}
          </span>
          <div className={styles.inputBox}>
            <img src="/icon/checkout/field-user.svg" alt="" className={styles.inputIcon} />
            <input
              type="text"
              value={form.nomComplet}
              onChange={(e) => setForm({ nomComplet: e.target.value })}
              placeholder={dict.checkout.fullNamePlaceholder}
              className={styles.input}
            />
          </div>
        </label>

        <label className={styles.field}>
          <span className={styles.label}>
            <span className={styles.required}>*</span>{dict.checkout.phoneLabel}
          </span>
          <div className={styles.inputBox}>
            <img src="/icon/checkout/field-phone.svg" alt="" className={styles.inputIcon} />
            <input
              type="tel"
              value={form.telephone}
              onChange={(e) => setForm({ telephone: e.target.value })}
              placeholder={dict.checkout.phonePlaceholder}
              className={styles.input}
            />
          </div>
          {form.telephone.trim() !== "" && !isValidPhone(form.telephone) && (
            <p className={styles.fieldHint}>{dict.checkout.phoneInvalidHint}</p>
          )}
        </label>

        <label className={styles.field}>
          <div className={styles.fieldHeader}>
            <span className={styles.label}>{dict.checkout.whatsappLabel}</span>
            <button
              type="button"
              className={styles.sameAsPhoneButton}
              onClick={() => setForm({ whatsapp: form.telephone })}
            >
              {dict.checkout.sameAsPhoneButton}
            </button>
          </div>
          <div className={styles.inputBox}>
            <img src="/icon/checkout/field-whatsapp.svg" alt="" className={styles.inputIcon} />
            <input
              type="tel"
              value={form.whatsapp}
              onChange={(e) => setForm({ whatsapp: e.target.value })}
              placeholder={dict.checkout.whatsappPlaceholder}
              className={styles.input}
            />
          </div>
        </label>

        <label className={styles.field}>
          <span className={styles.label}>{dict.checkout.emailLabel}</span>
          <div className={styles.inputBox}>
            <img src="/icon/checkout/field-mail.svg" alt="" className={styles.inputIcon} />
            <input
              type="email"
              value={form.email}
              onChange={(e) => setForm({ email: e.target.value })}
              placeholder={dict.checkout.emailPlaceholder}
              className={styles.input}
            />
          </div>
          {form.email.trim() !== "" && !isValidEmail(form.email) && (
            <p className={styles.fieldHint}>{dict.checkout.emailInvalidHint}</p>
          )}
        </label>

        <label className={styles.field}>
          <span className={styles.label}>{dict.checkout.addressOptionalLabel}</span>
          <div className={styles.inputBox}>
            <img src="/icon/checkout/field-address.svg" alt="" className={styles.inputIcon} />
            <input
              type="text"
              value={form.adresse}
              onChange={(e) => setForm({ adresse: e.target.value })}
              placeholder={dict.checkout.addressPlaceholder}
              className={styles.input}
            />
          </div>
        </label>

        <label className={styles.field}>
          <span className={styles.label}>{dict.checkout.deliveryNoteLabel}</span>
          <div className={styles.inputBox}>
            <img src="/icon/checkout/field-address.svg" alt="" className={styles.inputIcon} />
            <input
              type="text"
              value={form.instructions}
              onChange={(e) => setForm({ instructions: e.target.value })}
              placeholder={dict.checkout.deliveryNotePlaceholder}
              className={styles.input}
            />
          </div>
        </label>

        <p className={styles.note}>
          <strong>{dict.checkout.requiredNoteLabel}</strong> {dict.checkout.requiredNoteText}
        </p>
      </div>
    </CheckoutMobileShell>
  );
}
