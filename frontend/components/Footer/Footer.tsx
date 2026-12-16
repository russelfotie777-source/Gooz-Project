"use client";

import { useState } from "react";
import { ApiValidationError, subscribeNewsletter } from "@/lib/api";
import { SOCIAL_LINKS } from "@/lib/contact";
import { useDictionary } from "@/lib/i18n/I18nProvider";
import LocaleLink from "@/lib/i18n/LocaleLink";
import { showToast } from "@/lib/toast";
import ScrollToTopButton from "./ScrollToTopButton";
import styles from "./Footer.module.css";

export default function Footer() {
  const dict = useDictionary();
  const [email, setEmail] = useState("");
  const [submitting, setSubmitting] = useState(false);

  async function handleNewsletterSubmit(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = email.trim();
    if (!trimmed) return;

    setSubmitting(true);
    try {
      await subscribeNewsletter(trimmed);
      showToast(dict.footer.newsletterSuccess, "success");
      setEmail("");
    } catch (err) {
      // The API's own messages are English (Laravel's default) and a lost
      // connection surfaces as a raw "Failed to fetch": the visitor only
      // ever sees the site's own wording, in their language.
      const invalidEmail = err instanceof ApiValidationError && err.status === 422;
      showToast(invalidEmail ? dict.footer.newsletterInvalidEmail : dict.footer.newsletterError, "error");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <footer className={styles.footer}>
      <div className={styles.columns}>
        <FooterColumn title={dict.footer.customerService} links={dict.footer.serviceLinks} />
        <FooterColumn title={dict.footer.aboutUs} links={dict.footer.aboutLinks} />

        <div className={styles.column}>
          <p className={styles.columnTitle}>{dict.footer.followUs}</p>
          <div className={styles.socialRow}>
            {SOCIAL_LINKS.map((social) => (
              <a
                key={social.name}
                href={social.url}
                target="_blank"
                rel="noopener noreferrer"
                className={styles.socialIcon}
                aria-label={social.name}
              >
                <img src={social.icon} alt="" className={styles.socialGlyph} />
              </a>
            ))}
          </div>

          <p className={styles.columnTitle}>{dict.footer.downloadApp}</p>
          <div className={styles.storeRow}>
            <img src="/icon/footer/store-appstore.svg" alt="App Store" className={styles.storeBadge} />
            <img src="/icon/footer/store-playstore.svg" alt="Play Store" className={styles.storeBadge} />
          </div>
        </div>
      </div>

      <div className={styles.newsletterRow}>
        <div>
          <p className={styles.columnTitle}>{dict.footer.paymentMethod}</p>
          <div className={styles.paymentRow}>
            <img src="/icon/footer/payment-mtn.png" alt="MTN Mobile Money" className={styles.paymentBadge} />
            <img src="/icon/footer/payment-orange.png" alt="Orange Money" className={styles.paymentBadge} />
            <div className={styles.paymentIcon} aria-label="Carte bancaire">
              <img src="/icon/footer/payment-card-1.svg" alt="" className={styles.paymentIconCard} />
              <img src="/icon/footer/payment-card-2.svg" alt="" className={styles.paymentIconHand} />
            </div>
          </div>
        </div>

        <form className={styles.newsletterForm} onSubmit={handleNewsletterSubmit}>
          <p className={styles.columnTitle}>{dict.footer.newsletter}</p>
          <div className={styles.newsletterField}>
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder={dict.footer.newsletterPlaceholder}
              className={styles.newsletterInput}
              disabled={submitting}
            />
            <button type="submit" className={styles.newsletterButton} disabled={submitting}>
              {submitting ? dict.footer.subscribing : dict.footer.subscribe}
            </button>
          </div>
        </form>
      </div>

      <p className={styles.copyright}>
        © {new Date().getFullYear()} Shopitech. {dict.footer.copyright}
      </p>

      <ScrollToTopButton />
    </footer>
  );
}

function FooterColumn({
  title,
  links,
}: {
  title: string;
  links: readonly { label: string; href: string }[];
}) {
  return (
    <div className={styles.column}>
      <p className={styles.columnTitle}>{title}</p>
      <ul className={styles.linkList}>
        {links.map((link) => (
          <li key={link.label}>
            <LocaleLink href={link.href} className={styles.link}>
              {link.label}
            </LocaleLink>
          </li>
        ))}
      </ul>
    </div>
  );
}
