import Image from "next/image";
import type { Locale } from "@/lib/i18n/config";
import { getDictionary } from "@/lib/i18n/getDictionary";
import LocaleLink from "@/lib/i18n/LocaleLink";
import { resolveMediaUrl } from "@/lib/api";
import { metaDescription } from "@/lib/seo";
import type { ArticleSummary } from "@/lib/types";
import { formatArticleDate } from "./blogFormat";
import styles from "./BlogPage.module.css";

// `article` is already localized (lib/localize.ts).
export default function ArticleCard({ article, lang }: { article: ArticleSummary; lang: Locale }) {
  const dict = getDictionary(lang).blog;
  const summary = article.excerpt || article.meta_description;

  return (
    <li>
      <LocaleLink href={`/blog/${article.slug}`} className={styles.card}>
        <span className={styles.cover}>
          {article.cover_image ? (
            <Image
              src={resolveMediaUrl(article.cover_image)}
              alt=""
              fill
              sizes="(min-width: 1024px) 30vw, (min-width: 640px) 45vw, 92vw"
              className={styles.coverImage}
            />
          ) : (
            <span className={styles.coverPlaceholder} aria-hidden="true">
              {dict.types[article.type]}
            </span>
          )}
        </span>
        <span className={styles.cardBody}>
          <span className={styles.badge}>{dict.types[article.type]}</span>
          <span className={styles.cardTitle}>{article.title}</span>
          {summary && <span className={styles.cardExcerpt}>{metaDescription(summary, 150)}</span>}
          <span className={styles.cardMeta}>
            <time dateTime={article.published_at}>{formatArticleDate(article.published_at, lang)}</time>
            <span className={styles.readMore}>{dict.readMore} →</span>
          </span>
        </span>
      </LocaleLink>
    </li>
  );
}
