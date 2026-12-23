import Image from "next/image";
import Header from "@/components/Header/Header";
import BottomNav from "@/components/BottomNav/BottomNav";
import Footer from "@/components/Footer/Footer";
import Markdown from "@/components/Markdown/Markdown";
import { resolveMediaUrl } from "@/lib/api";
import type { Locale } from "@/lib/i18n/config";
import { getDictionary } from "@/lib/i18n/getDictionary";
import LocaleLink from "@/lib/i18n/LocaleLink";
import { parseMarkdown, readingMinutes } from "@/lib/markdown";
import type { Article, ArticleSummary } from "@/lib/types";
import pageStyles from "@/components/CollectionPage/CollectionPage.module.css";
import ArticleCard from "./ArticleCard";
import ArticleProducts from "./ArticleProducts";
import { blogListPath, formatArticleDate } from "./blogFormat";
import styles from "./BlogPage.module.css";

interface BlogArticlePageProps {
  lang: Locale;
  /** Already localized. */
  article: Article;
  /** Other articles to suggest, already localized. */
  related: ArticleSummary[];
  /** English page of an article only written in French so far. */
  frenchOnly: boolean;
}

// A table of contents once an article has enough sections to need one.
const TOC_MIN_SECTIONS = 3;

export default function BlogArticlePage({ lang, article, related, frenchOnly }: BlogArticlePageProps) {
  const dict = getDictionary(lang).blog;
  const sections = parseMarkdown(article.content).flatMap((block) =>
    block.kind === "heading" && block.level === 2 ? [{ id: block.id, text: block.text }] : []
  );
  const updated = article.updated_at.slice(0, 10) > article.published_at.slice(0, 10);

  return (
    <div className={pageStyles.page}>
      <Header />

      <main className={pageStyles.main}>
        <nav className={pageStyles.breadcrumb} aria-label="Breadcrumb">
          <LocaleLink href="/">{getDictionary(lang).collections.breadcrumbHome}</LocaleLink>
          <span aria-hidden="true">/</span>
          <LocaleLink href="/blog">{dict.breadcrumb}</LocaleLink>
          <span aria-hidden="true">/</span>
          <LocaleLink href={`/${blogListPath(article.type, 1)}`}>{dict.types[article.type]}</LocaleLink>
        </nav>

        <article className={styles.article} lang={frenchOnly ? "fr" : undefined}>
          <header className={styles.articleHeader}>
            <span className={styles.badge}>{dict.types[article.type]}</span>
            <h1 className={styles.articleTitle}>{article.title}</h1>
            <p className={styles.articleMeta}>
              <time dateTime={article.published_at}>{dict.publishedOn(formatArticleDate(article.published_at, lang))}</time>
              {updated && (
                <>
                  <span aria-hidden="true"> · </span>
                  <time dateTime={article.updated_at}>{dict.updatedOn(formatArticleDate(article.updated_at, lang))}</time>
                </>
              )}
              <span aria-hidden="true"> · </span>
              <span>{dict.readingTime(readingMinutes(article.content))}</span>
            </p>
            {frenchOnly && <p className={pageStyles.notice}>{dict.frenchOnly}</p>}
            {article.excerpt && <p className={styles.lead}>{article.excerpt}</p>}
          </header>

          {article.cover_image && (
            <div className={styles.articleCover}>
              <Image
                src={resolveMediaUrl(article.cover_image)}
                alt=""
                fill
                priority
                sizes="(min-width: 1024px) 760px, 100vw"
                className={styles.coverImage}
              />
            </div>
          )}

          {sections.length >= TOC_MIN_SECTIONS && (
            <nav className={styles.toc} aria-labelledby="article-toc">
              <p id="article-toc" className={styles.tocTitle}>
                {dict.tableOfContents}
              </p>
              <ol className={styles.tocList}>
                {sections.map((section) => (
                  <li key={section.id}>
                    <a href={`#${section.id}`}>{section.text}</a>
                  </li>
                ))}
              </ol>
            </nav>
          )}

          <Markdown source={article.content} lang={lang} />

          {article.faq.length > 0 && (
            <section className={styles.faq} aria-labelledby="article-faq">
              <h2 id="article-faq" className={styles.sectionTitle}>
                {dict.faqTitle}
              </h2>
              {article.faq.map((item, index) => (
                <details key={index} className={styles.faqItem} open={index === 0}>
                  <summary className={styles.faqQuestion}>{item.question}</summary>
                  <div className={styles.faqAnswer}>
                    <Markdown source={item.answer} lang={lang} />
                  </div>
                </details>
              ))}
            </section>
          )}
        </article>

        {article.products.length > 0 && (
          <section className={styles.related} aria-labelledby="article-products">
            <h2 id="article-products" className={styles.sectionTitle}>
              {dict.productsTitle}
            </h2>
            <ArticleProducts products={article.products} />
          </section>
        )}

        {related.length > 0 && (
          <section className={styles.related} aria-labelledby="article-more">
            <h2 id="article-more" className={styles.sectionTitle}>
              {dict.moreArticles}
            </h2>
            <ul className={styles.grid}>
              {related.map((item) => (
                <ArticleCard key={item.id} article={item} lang={lang} />
              ))}
            </ul>
          </section>
        )}
      </main>

      <Footer />

      <BottomNav />
    </div>
  );
}
