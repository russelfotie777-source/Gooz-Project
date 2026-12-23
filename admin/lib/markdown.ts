// The small Markdown dialect blog articles are written in (admin > Blog),
// parsed into plain data that components/Markdown renders as React
// elements — never as raw HTML, so nothing typed in the back office can
// inject markup or scripts. No dependency: only what the editor's toolbar
// offers is supported.
//
//   ## Title / ### Subtitle      headings (a single # counts as ##: the
//                                article title is the page's only h1)
//   - item / * item / 1. item    lists
//   > text                       highlighted tip box
//   ![description](url)          image on its own line
//   ---                          separator
//   **bold**, *italic*, [text](url) inside any text
//
// Copy of frontend/lib/markdown.ts (the storefront renders articles with
// it): this one feeds the editor preview. Keep both in sync.

export type Inline =
  | { kind: "text"; text: string }
  | { kind: "strong"; children: Inline[] }
  | { kind: "em"; children: Inline[] }
  | { kind: "link"; href: string; children: Inline[] };

export type Block =
  | { kind: "heading"; level: 2 | 3; id: string; text: string; children: Inline[] }
  | { kind: "paragraph"; children: Inline[] }
  | { kind: "list"; ordered: boolean; items: Inline[][] }
  | { kind: "quote"; children: Inline[][] }
  | { kind: "image"; src: string; alt: string }
  | { kind: "rule" };

// Links: web, mail and phone links, and paths of this site. Anything else
// (javascript:, data:...) is shown as plain text.
export function safeHref(url: string): string | null {
  const trimmed = url.trim();
  if (/^(https?:\/\/|mailto:|tel:)/i.test(trimmed)) return trimmed;
  if (/^\/(?!\/)/.test(trimmed) || trimmed.startsWith("#")) return trimmed;
  return null;
}

function safeImageSrc(url: string): string | null {
  const trimmed = url.trim();
  return /^https:\/\//i.test(trimmed) || /^\/(?!\/)/.test(trimmed) ? trimmed : null;
}

export function headingId(text: string): string {
  return (
    text
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "") || "section"
  );
}

const INLINE_PATTERN = /\*\*(.+?)\*\*|\[([^\]]+)\]\(([^)\s]+)\)|\*(?!\s)(.+?)\*|_(?!\s)(.+?)_/;

export function parseInline(text: string): Inline[] {
  const result: Inline[] = [];
  let rest = text;

  while (rest) {
    const match = INLINE_PATTERN.exec(rest);
    if (!match) {
      result.push({ kind: "text", text: rest });
      break;
    }
    if (match.index > 0) result.push({ kind: "text", text: rest.slice(0, match.index) });

    const [whole, bold, linkText, linkUrl, star, underscore] = match;
    if (bold !== undefined) {
      result.push({ kind: "strong", children: parseInline(bold) });
    } else if (linkText !== undefined) {
      const href = safeHref(linkUrl);
      result.push(href ? { kind: "link", href, children: parseInline(linkText) } : { kind: "text", text: linkText });
    } else {
      result.push({ kind: "em", children: parseInline(star ?? underscore) });
    }
    rest = rest.slice(match.index + whole.length);
  }

  // Merge neighbouring text runs (from unmatched markers) into one.
  return result.reduce<Inline[]>((merged, node) => {
    const last = merged[merged.length - 1];
    if (node.kind === "text" && last?.kind === "text") last.text += node.text;
    else merged.push(node);
    return merged;
  }, []);
}

/** Plain text of some inline content (heading ids, table of contents, FAQ data for Google). */
export function inlineText(nodes: Inline[]): string {
  return nodes.map((node) => (node.kind === "text" ? node.text : inlineText(node.children))).join("");
}

const HEADING = /^(#{1,3})\s+(.+?)\s*#*$/;
const UNORDERED = /^[-*•]\s+(.*)$/;
const ORDERED = /^\d+[.)]\s+(.*)$/;
const QUOTE = /^>\s?(.*)$/;
const IMAGE = /^!\[([^\]]*)\]\(([^)\s]+)\)$/;
const RULE = /^(-{3,}|\*{3,}|_{3,})$/;

export function parseMarkdown(source: string): Block[] {
  const lines = source.replace(/\r\n?/g, "\n").split("\n");
  const blocks: Block[] = [];
  const usedIds = new Map<string, number>();
  let paragraph: string[] = [];

  const flushParagraph = () => {
    if (paragraph.length > 0) {
      blocks.push({ kind: "paragraph", children: parseInline(paragraph.join(" ")) });
      paragraph = [];
    }
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();

    if (!line) {
      flushParagraph();
      continue;
    }

    const heading = HEADING.exec(line);
    if (heading) {
      flushParagraph();
      const children = parseInline(heading[2]);
      const text = inlineText(children);
      // Two headings with the same text still get distinct anchors.
      const base = headingId(text);
      const seen = usedIds.get(base) ?? 0;
      usedIds.set(base, seen + 1);
      blocks.push({
        kind: "heading",
        level: heading[1].length === 3 ? 3 : 2,
        id: seen === 0 ? base : `${base}-${seen + 1}`,
        text,
        children,
      });
      continue;
    }

    if (RULE.test(line)) {
      flushParagraph();
      blocks.push({ kind: "rule" });
      continue;
    }

    const image = IMAGE.exec(line);
    if (image) {
      flushParagraph();
      const src = safeImageSrc(image[2]);
      if (src) blocks.push({ kind: "image", src, alt: image[1].trim() });
      continue;
    }

    const listPattern = UNORDERED.test(line) ? UNORDERED : ORDERED.test(line) ? ORDERED : null;
    if (listPattern) {
      flushParagraph();
      const items: Inline[][] = [];
      while (i < lines.length && listPattern.exec(lines[i].trim())) {
        items.push(parseInline(listPattern.exec(lines[i].trim())![1]));
        i++;
      }
      i--;
      blocks.push({ kind: "list", ordered: listPattern === ORDERED, items });
      continue;
    }

    if (QUOTE.test(line)) {
      flushParagraph();
      const quoteLines: string[] = [];
      while (i < lines.length && QUOTE.test(lines[i].trim())) {
        quoteLines.push(QUOTE.exec(lines[i].trim())![1]);
        i++;
      }
      i--;
      // A "> " line left empty separates paragraphs inside the box.
      const paragraphs = quoteLines
        .join("\n")
        .split(/\n\s*\n/)
        .map((text) => text.replace(/\n/g, " ").trim())
        .filter(Boolean);
      blocks.push({ kind: "quote", children: paragraphs.map(parseInline) });
      continue;
    }

    paragraph.push(line);
  }

  flushParagraph();
  return blocks;
}

/** Plain text of a whole article (reading time, descriptions). */
export function markdownText(source: string): string {
  return parseMarkdown(source)
    .map((block) => {
      switch (block.kind) {
        case "heading":
          return block.text;
        case "paragraph":
          return inlineText(block.children);
        case "list":
          return block.items.map(inlineText).join(" ");
        case "quote":
          return block.children.map(inlineText).join(" ");
        default:
          return "";
      }
    })
    .filter(Boolean)
    .join(" ");
}

// ~200 words a minute, at least one.
export function readingMinutes(source: string): number {
  const words = markdownText(source).split(/\s+/).filter(Boolean).length;
  return Math.max(1, Math.round(words / 200));
}
