import { Fragment, type ReactNode } from "react";
import type { Locale } from "@/lib/i18n/config";
import { parseMarkdown, type Block, type Inline } from "@/lib/markdown";
import styles from "./Markdown.module.css";

// Renders a blog article's Markdown (lib/markdown.ts) as React elements.
// Server component: articles are fully in the HTML search engines get.

// Site paths written without the language ("/frais-livraison") get the
// page's; links to other sites open in a new tab.
function linkProps(href: string, lang: Locale) {
  if (href.startsWith("/")) {
    const path = href.split(/[?#]/, 1)[0];
    const prefixed = path === `/${lang}` || /^\/(fr|en)(\/|$)/.test(path) ? href : `/${lang}${href}`;
    return { href: prefixed };
  }
  if (/^https?:\/\//i.test(href)) return { href, target: "_blank", rel: "noopener noreferrer" };
  return { href };
}

function renderInline(nodes: Inline[], lang: Locale): ReactNode {
  return nodes.map((node, index) => {
    switch (node.kind) {
      case "text":
        return <Fragment key={index}>{node.text}</Fragment>;
      case "strong":
        return <strong key={index}>{renderInline(node.children, lang)}</strong>;
      case "em":
        return <em key={index}>{renderInline(node.children, lang)}</em>;
      case "link":
        return (
          <a key={index} className={styles.link} {...linkProps(node.href, lang)}>
            {renderInline(node.children, lang)}
          </a>
        );
    }
  });
}

function renderBlock(block: Block, index: number, lang: Locale): ReactNode {
  switch (block.kind) {
    case "heading": {
      const Tag = block.level === 2 ? "h2" : "h3";
      return (
        <Tag key={index} id={block.id} className={block.level === 2 ? styles.h2 : styles.h3}>
          {renderInline(block.children, lang)}
        </Tag>
      );
    }
    case "paragraph":
      return (
        <p key={index} className={styles.paragraph}>
          {renderInline(block.children, lang)}
        </p>
      );
    case "list": {
      const Tag = block.ordered ? "ol" : "ul";
      return (
        <Tag key={index} className={styles.list}>
          {block.items.map((item, itemIndex) => (
            <li key={itemIndex}>{renderInline(item, lang)}</li>
          ))}
        </Tag>
      );
    }
    case "quote":
      return (
        <aside key={index} className={styles.tip}>
          {block.children.map((paragraph, paragraphIndex) => (
            <p key={paragraphIndex}>{renderInline(paragraph, lang)}</p>
          ))}
        </aside>
      );
    case "image":
      return (
        <figure key={index} className={styles.figure}>
          {/* Any image URL the editor typed (media library, other sites):
              next/image only accepts configured hosts. */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={block.src} alt={block.alt} loading="lazy" decoding="async" className={styles.image} />
          {block.alt && <figcaption className={styles.caption}>{block.alt}</figcaption>}
        </figure>
      );
    case "rule":
      return <hr key={index} className={styles.rule} />;
  }
}

export default function Markdown({ source, lang }: { source: string; lang: Locale }) {
  return <div className={styles.content}>{parseMarkdown(source).map((block, index) => renderBlock(block, index, lang))}</div>;
}
