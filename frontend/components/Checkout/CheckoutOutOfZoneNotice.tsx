"use client";

import { WHATSAPP_NUMBER } from "@/lib/contact";
import { useDictionary } from "@/lib/i18n/I18nProvider";
import styles from "./CheckoutOutOfZoneNotice.module.css";

/** Home delivery refused: the chosen place is beyond the admin-set maximum
 *  distance (see CheckoutContext's "outOfZone"). Points to what still works. */
export default function CheckoutOutOfZoneNotice() {
  const dict = useDictionary();
  const href = `https://wa.me/${WHATSAPP_NUMBER}?text=${encodeURIComponent(dict.checkout.outOfZoneWhatsappMessage)}`;

  return (
    <div className={styles.notice} role="alert">
      <p className={styles.text}>{dict.checkout.outOfZoneText}</p>
      <a href={href} target="_blank" rel="noopener noreferrer" className={styles.link}>
        {dict.checkout.outOfZoneWhatsapp}
      </a>
    </div>
  );
}
