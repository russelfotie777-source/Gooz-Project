"use client";

import type { Category } from "@/lib/types";
import { useDictionary, useLang } from "@/lib/i18n/I18nProvider";
import { localizedName } from "@/lib/localize";
import LocaleLink from "@/lib/i18n/LocaleLink";
import styles from "./CategoryList.module.css";

interface CategoryListProps {
  categories: Category[];
}

export default function CategoryList({ categories }: CategoryListProps) {
  const dict = useDictionary();
  const lang = useLang();

  return (
    <nav className={styles.wrapper} aria-label={dict.home.categoriesNav}>
      <ul className={styles.list}>
        {categories.map((category) => (
          <li key={category.id} className={styles.item}>
            <LocaleLink href={`/categories/${category.slug}`} className={styles.button}>
              <span className={styles.cardBadge}>
                {category.image ? (
                  <img src={category.image} alt="" className={styles.cardImage} />
                ) : (
                  <span className={styles.cardInitial}>{localizedName(category, lang).charAt(0).toUpperCase()}</span>
                )}
              </span>
              <span className={styles.label}>{localizedName(category, lang)}</span>
            </LocaleLink>
          </li>
        ))}
      </ul>
    </nav>
  );
}
