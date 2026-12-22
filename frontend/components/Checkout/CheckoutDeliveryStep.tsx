"use client";

import { useEffect } from "react";
import { useDictionary, useLang } from "@/lib/i18n/I18nProvider";
import { localizedName } from "@/lib/localize";
import { useLocaleRouter } from "@/lib/i18n/useLocaleRouter";
import { formatPrice } from "@/lib/pricing";
import CheckoutMobileShell from "./CheckoutMobileShell";
import { useCheckout } from "./CheckoutContext";
import CheckoutLocationMap from "./CheckoutLocationMap";
import CheckoutOutOfZoneNotice from "./CheckoutOutOfZoneNotice";
import styles from "./CheckoutDeliveryStep.module.css";
// Same field look as step 1 (the ville/quartier selects used to live there).
import fieldStyles from "./CheckoutAddressStep.module.css";

const PLACEHOLDER_IMAGE = "/images/placeholder-product.svg";

export default function CheckoutDeliveryStep() {
  const dict = useDictionary();
  const lang = useLang();
  const router = useLocaleRouter();
  const {
    isAddressComplete,
    items,
    deliveryMethod,
    setDeliveryMethod,
    isDeliveryReady,
    deliveryFee,
    deliveryStatus,
    warehouse,
    form,
    setForm,
    cities,
    neighborhoods: allNeighborhoods,
    locationMode,
    setLocationMode,
    pin,
    quartierLookupPending,
  } = useCheckout();

  const neighborhoods = form.cityId ? allNeighborhoods.filter((n) => n.city_id === Number(form.cityId)) : [];
  // What the home delivery fee is computed from: the listed quartier, or the
  // point placed on the map.
  const placeChosen = locationMode === "gps" ? Boolean(pin) : Boolean(form.neighborhoodId);

  // Reaching this step directly (typed URL, browser back/forward) without a
  // completed address used to just show the delivery form anyway — nothing
  // stopped placeOrder() from being called downstream with an incomplete
  // shipping address.
  useEffect(() => {
    if (!isAddressComplete) {
      router.replace("/checkout/adresse");
    }
  }, [isAddressComplete, router]);

  if (!isAddressComplete) return null;

  return (
    <CheckoutMobileShell
      step={2}
      continueLabel={dict.checkout.continueButton}
      continueDisabled={!isDeliveryReady}
      onContinue={() => router.push("/checkout/paiement")}
    >
      <div>
        <h1 className={styles.title}>{dict.checkout.cartSummaryTitle}</h1>
        <div className={styles.summaryCard}>
          {items.map((item) => {
            const image = item.product.images.find((img) => img.is_primary) ?? item.product.images[0];
            return (
              <div key={item.id} className={styles.summaryRow}>
                <div className={styles.imageWrapper}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={image?.image_url ?? PLACEHOLDER_IMAGE}
                    alt={localizedName(item.product, lang)}
                    className={styles.image}
                    onError={(e) => {
                      if (e.currentTarget.src.endsWith(PLACEHOLDER_IMAGE)) return;
                      e.currentTarget.src = PLACEHOLDER_IMAGE;
                    }}
                  />
                </div>
                <div className={styles.summaryInfo}>
                  <p className={styles.summaryName}>{localizedName(item.product, lang)}</p>
                  <p className={styles.summaryPrice}>{formatPrice(item.line_total)}</p>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      <div>
        <h1 className={styles.title}>{dict.checkout.deliveryPlaceTitle}</h1>
        <div className={styles.methods}>
          <button
            type="button"
            className={`${styles.methodCard} ${deliveryMethod === "domicile" ? styles.methodCardActive : ""}`}
            onClick={() => setDeliveryMethod("domicile")}
          >
            <div className={styles.methodTop}>
              <img
                src={deliveryMethod === "domicile" ? "/icon/checkout/radio-checked.svg" : "/icon/checkout/radio-unchecked.svg"}
                alt=""
                className={styles.radioIcon}
              />
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/icon/checkout/delivery-home-photo.png" alt="" className={styles.methodPhoto} />
            </div>
            <p className={styles.methodLabel}>{dict.checkout.homeDelivery}</p>
            <p className={styles.methodHint}>{dict.checkout.homeDeliveryHintMobile}</p>
            <p className={styles.methodFee}>
              {dict.checkout.fee}{" "}
              <span className={styles.methodFeeValue}>
                {deliveryMethod === "domicile" && !placeChosen
                  ? dict.checkout.feeAfterQuartier
                  : deliveryMethod === "domicile" && deliveryStatus === "outOfZone"
                    ? dict.checkout.outOfZoneFee
                    : deliveryMethod === "domicile" && deliveryStatus === "loading"
                      ? dict.checkout.calculating
                      : deliveryMethod === "domicile" && deliveryStatus === "error"
                        ? dict.checkout.unavailable
                        : deliveryMethod === "domicile"
                          ? formatPrice(deliveryFee)
                          : "—"}
              </span>
            </p>
          </button>

          <button
            type="button"
            className={`${styles.methodCard} ${deliveryMethod === "agence" ? styles.methodCardActive : ""}`}
            onClick={() => setDeliveryMethod("agence")}
          >
            <div className={styles.methodTop}>
              <img
                src={deliveryMethod === "agence" ? "/icon/checkout/radio-checked.svg" : "/icon/checkout/radio-unchecked.svg"}
                alt=""
                className={styles.radioIcon}
              />
              <img src="/icon/checkout/storefront.svg" alt="" className={styles.methodIcon} />
            </div>
            <p className={styles.methodLabel}>{dict.checkout.pickupTitleMobile}</p>
            <p className={styles.methodHint}>{warehouse ? warehouse.name : dict.checkout.pickupTitleMobile}</p>
            <p className={styles.methodFee}>
              {dict.checkout.fee} <span className={styles.methodFeeValue}>{formatPrice(0)}</span>
            </p>
          </button>
        </div>
      </div>

      {/* Only for home delivery: pickup never shows (or requires) these. */}
      {deliveryMethod === "domicile" && (
        <div className={fieldStyles.card}>
          <h2 className={fieldStyles.title}>{dict.checkout.deliveryAreaTitle}</h2>

          {locationMode === "list" ? (
            <>
              <label className={fieldStyles.field}>
                <span className={fieldStyles.label}>
                  <span className={fieldStyles.required}>*</span>
                  {dict.checkout.villeLabel}
                </span>
                <div className={fieldStyles.inputBox}>
                  <img src="/icon/checkout/field-address.svg" alt="" className={fieldStyles.inputIcon} />
                  <select
                    value={form.cityId}
                    onChange={(e) => setForm({ cityId: e.target.value, neighborhoodId: "" })}
                    className={fieldStyles.select}
                    required
                  >
                    <option value="">{dict.checkout.selectVille}</option>
                    {cities.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                  <img src="/icon/product-detail/chevron-down.svg" alt="" className={fieldStyles.selectChevron} />
                </div>
              </label>

              <label className={fieldStyles.field}>
                <span className={fieldStyles.label}>
                  <span className={fieldStyles.required}>*</span>
                  {dict.checkout.quartierLabel}
                </span>
                <div className={fieldStyles.inputBox}>
                  <img src="/icon/checkout/field-address.svg" alt="" className={fieldStyles.inputIcon} />
                  <select
                    value={form.neighborhoodId}
                    onChange={(e) => setForm({ neighborhoodId: e.target.value })}
                    disabled={!form.cityId}
                    className={fieldStyles.select}
                    required
                  >
                    <option value="">{dict.checkout.selectQuartier}</option>
                    {neighborhoods.map((n) => (
                      <option key={n.id} value={n.id}>
                        {n.name}
                      </option>
                    ))}
                  </select>
                  <img src="/icon/product-detail/chevron-down.svg" alt="" className={fieldStyles.selectChevron} />
                </div>
              </label>

              <button type="button" className={fieldStyles.sameAsPhoneButton} onClick={() => setLocationMode("gps")}>
                {dict.checkout.notInListLink}
              </button>
            </>
          ) : (
            <>
              <CheckoutLocationMap />

              <label className={fieldStyles.field}>
                <span className={fieldStyles.label}>
                  <span className={fieldStyles.required}>*</span>
                  {dict.checkout.quartierLabel}
                </span>
                <div className={fieldStyles.inputBox}>
                  <img src="/icon/checkout/field-address.svg" alt="" className={fieldStyles.inputIcon} />
                  <input
                    type="text"
                    value={form.gpsQuartier}
                    onChange={(e) => setForm({ gpsQuartier: e.target.value })}
                    placeholder={
                      quartierLookupPending ? dict.checkout.gpsQuartierLooking : dict.checkout.gpsQuartierPlaceholder
                    }
                    className={fieldStyles.input}
                    maxLength={100}
                    required
                  />
                </div>
              </label>

              <label className={fieldStyles.field}>
                <span className={fieldStyles.label}>{dict.checkout.repereLabel}</span>
                <div className={fieldStyles.inputBox}>
                  <img src="/icon/checkout/field-address.svg" alt="" className={fieldStyles.inputIcon} />
                  <input
                    type="text"
                    value={form.repere}
                    onChange={(e) => setForm({ repere: e.target.value })}
                    placeholder={dict.checkout.reperePlaceholder}
                    className={fieldStyles.input}
                    maxLength={200}
                  />
                </div>
              </label>

              <button type="button" className={fieldStyles.sameAsPhoneButton} onClick={() => setLocationMode("list")}>
                {dict.checkout.backToListLink}
              </button>
            </>
          )}

          {deliveryStatus === "outOfZone" && <CheckoutOutOfZoneNotice />}

          <p className={fieldStyles.note}>
            <strong>{dict.checkout.requiredNoteLabel}</strong> {dict.checkout.requiredNoteText}
          </p>
        </div>
      )}
    </CheckoutMobileShell>
  );
}
