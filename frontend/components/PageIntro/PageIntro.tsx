import styles from "./PageIntro.module.css";

interface PageIntroProps {
  /** e.g. "En savoir plus sur Réseau & WiFi" */
  title: string;
  /** The category's or brand's introduction (admin); blank-line-separated
   *  paragraphs each get their own <p>. */
  text: string;
}

// Placed at the bottom of category and brand pages, just above the footer:
// the top of the page stays title → products, while the text stays visible
// and in the HTML for search engines (never hidden — Google treats text
// hidden from visitors as spam).
export default function PageIntro({ title, text }: PageIntroProps) {
  const paragraphs = text
    .split(/\n\s*\n/)
    .map((paragraph) => paragraph.trim())
    .filter(Boolean);

  return (
    <section className={styles.intro} aria-labelledby="page-intro-title">
      <h2 id="page-intro-title" className={styles.title}>
        {title}
      </h2>
      {paragraphs.map((paragraph, index) => (
        <p key={index} className={styles.text}>
          {paragraph}
        </p>
      ))}
    </section>
  );
}
