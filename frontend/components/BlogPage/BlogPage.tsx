import Header from "@/components/Header/Header";
import BottomNav from "@/components/BottomNav/BottomNav";
import Footer from "@/components/Footer/Footer";
import type { Locale } from "@/lib/i18n/config";
import { getDictionary } from "@/lib/i18n/getDictionary";
import LocaleLink from "@/lib/i18n/LocaleLink";
import type { ArticleSummary, ArticleType } from "@/lib/types";
import pageStyles from "@/components/CollectionPage/CollectionPage.module.css";
import ArticleCard from "./ArticleCard";
import { ARTICLE_TYPES, blogListPath } from "./blogFormat";
import styles from "./BlogPage.module.css";

interface BlogPageProps {
  lang: Locale;
  /** Already localized. */
  articles: ArticleSummary[];
  type: ArticleType | null;
  page: number;
  lastPage: number;
}

// /blog: every published article, newest first, filterable by type. Plain
// links everywhere (filters, pages) so crawlers reach every article.
export default function BlogPage({ lang, articles, type, page, lastPage }: BlogPageProps) {
  const dict = getDictionary(lang).blog;

  return (
    <div className={pageStyles.page}>
      <Header />

      <main className={pageStyles.main}>
        <nav className={pageStyles.breadcrumb} aria-label="Breadcrumb">
          <LocaleLink href="/">{getDictionary(lang).collections.breadcrumbHome}</LocaleLink>
          <span aria-hidden="true">/</span>
          <LocaleLink href="/blog" aria-current={type ? undefined : "page"}>
            {dict.breadcrumb}
          </LocaleLink>
          {type && (
            <>
              <span aria-hidden="true">/</span>
              <LocaleLink href={`/${blogListPath(type, 1)}`} aria-current="page">
                {dict.types[type]}
              </LocaleLink>
            </>
          )}
        </nav>

        <header className={styles.header}>
          <h1 className={styles.title}>{type ? dict.types[type] : dict.heading}</h1>
          <p className={styles.description}>{type ? dict.typeDescriptions[type] : dict.description}</p>
        </header>

        <nav className={styles.filters} aria-label={dict.title}>
          <LocaleLink href="/blog" className={styles.filter} aria-current={type ? undefined : "page"}>
            {dict.all}
          </LocaleLink>
          {ARTICLE_TYPES.map((item) => (
            <LocaleLink
              key={item}
              href={`/${blogListPath(item, 1)}`}
              className={styles.filter}
              aria-current={item === type ? "page" : undefined}
            >
              {dict.types[item]}
            </LocaleLink>
          ))}
        </nav>

        {articles.length > 0 ? (
          <ul className={styles.grid}>
            {articles.map((article) => (
              <ArticleCard key={article.id} article={article} lang={lang} />
            ))}
          </ul>
        ) : (
          <p className={styles.empty}>{dict.empty}</p>
        )}

        {lastPage > 1 && (
          <nav className={styles.pager} aria-label="Pagination">
            {page > 1 ? (
              <LocaleLink href={`/${blogListPath(type, page - 1)}`} className={styles.pagerLink} rel="prev">
                ← {dict.previous}
              </LocaleLink>
            ) : (
              <span />
            )}
            <span className={styles.pagerStatus}>
              {page} / {lastPage}
            </span>
            {page < lastPage ? (
              <LocaleLink href={`/${blogListPath(type, page + 1)}`} className={styles.pagerLink} rel="next">
                {dict.next} →
              </LocaleLink>
            ) : (
              <span />
            )}
          </nav>
        )}
      </main>

      <Footer />

      <BottomNav />
    </div>
  );
}
