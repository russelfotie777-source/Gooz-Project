import { describe, expect, test } from "vitest";
import { markdownText, parseInline, parseMarkdown, readingMinutes, safeHref } from "@/lib/markdown";

describe("parseInline", () => {
  test("bold, italic and links, nested", () => {
    expect(parseInline("Un **routeur [WiFi 6](/categories/reseau)** *rapide*.")).toEqual([
      { kind: "text", text: "Un " },
      {
        kind: "strong",
        children: [
          { kind: "text", text: "routeur " },
          { kind: "link", href: "/categories/reseau", children: [{ kind: "text", text: "WiFi 6" }] },
        ],
      },
      { kind: "text", text: " " },
      { kind: "em", children: [{ kind: "text", text: "rapide" }] },
      { kind: "text", text: "." },
    ]);
  });

  test("a dangerous link is kept as plain text", () => {
    expect(parseInline("[clic](javascript:alert)")).toEqual([{ kind: "text", text: "clic" }]);
    expect(safeHref("data:text/html,x")).toBeNull();
    expect(safeHref("//evil.example")).toBeNull();
    expect(safeHref("https://shopitech.cm")).toBe("https://shopitech.cm");
    expect(safeHref("tel:+237688407756")).toBe("tel:+237688407756");
  });

  test("lone markers stay as typed", () => {
    expect(parseInline("2 * 3 = 6")).toEqual([{ kind: "text", text: "2 * 3 = 6" }]);
  });
});

describe("parseMarkdown", () => {
  const source = [
    "# Choisir son routeur",
    "Premier paragraphe",
    "sur deux lignes.",
    "",
    "### Les critères",
    "- Portée",
    "- **Vitesse**",
    "",
    "1. Mesurer",
    "2. Comparer",
    "",
    "> Astuce : placez-le en hauteur.",
    ">",
    "> Loin des murs épais.",
    "",
    "![Routeur posé sur une étagère](https://cdn.example/routeur.avif)",
    "![piège](javascript:alert)",
    "---",
    "## Les critères",
  ].join("\n");
  const blocks = parseMarkdown(source);

  test("headings: a single # becomes h2, ids are unique", () => {
    const headings = blocks.filter((block) => block.kind === "heading");
    expect(headings.map((h) => [h.level, h.id])).toEqual([
      [2, "choisir-son-routeur"],
      [3, "les-criteres"],
      [2, "les-criteres-2"],
    ]);
  });

  test("paragraph lines join, lists and tip boxes group", () => {
    expect(blocks[1]).toEqual({ kind: "paragraph", children: [{ kind: "text", text: "Premier paragraphe sur deux lignes." }] });
    expect(blocks[3]).toMatchObject({ kind: "list", ordered: false, items: { length: 2 } });
    expect(blocks[4]).toMatchObject({ kind: "list", ordered: true, items: { length: 2 } });
    expect(blocks[5]).toMatchObject({ kind: "quote", children: { length: 2 } });
  });

  test("images only from safe URLs, separators", () => {
    expect(blocks[6]).toEqual({ kind: "image", src: "https://cdn.example/routeur.avif", alt: "Routeur posé sur une étagère" });
    expect(blocks[7]).toEqual({ kind: "rule" });
    expect(blocks.filter((block) => block.kind === "image")).toHaveLength(1);
  });

  test("plain text and reading time", () => {
    expect(markdownText("## Titre\n\nDu **gras** et un [lien](/aide).")).toBe("Titre Du gras et un lien.");
    expect(readingMinutes("mot ".repeat(1000))).toBe(5);
    expect(readingMinutes("court")).toBe(1);
  });
});
