"use client";

import { Fragment, type ReactNode } from "react";
import { parseMarkdown, type Block, type Inline } from "@/lib/markdown";

// The editor's "Aperçu" tab: same parser as the storefront
// (frontend/components/Markdown), rendered with the admin's styles.

function renderInline(nodes: Inline[]): ReactNode {
  return nodes.map((node, index) => {
    switch (node.kind) {
      case "text":
        return <Fragment key={index}>{node.text}</Fragment>;
      case "strong":
        return <strong key={index} className="font-semibold text-white">{renderInline(node.children)}</strong>;
      case "em":
        return <em key={index}>{renderInline(node.children)}</em>;
      case "link":
        return (
          <a key={index} href={node.href} target="_blank" rel="noopener noreferrer" className="text-brand-blue underline">
            {renderInline(node.children)}
          </a>
        );
    }
  });
}

function renderBlock(block: Block, index: number): ReactNode {
  switch (block.kind) {
    case "heading":
      return block.level === 2 ? (
        <h2 key={index} className="mt-3 text-xl font-bold text-white">{renderInline(block.children)}</h2>
      ) : (
        <h3 key={index} className="mt-2 text-lg font-semibold text-white">{renderInline(block.children)}</h3>
      );
    case "paragraph":
      return <p key={index}>{renderInline(block.children)}</p>;
    case "list": {
      const Tag = block.ordered ? "ol" : "ul";
      return (
        <Tag key={index} className={`flex flex-col gap-1 pl-6 ${block.ordered ? "list-decimal" : "list-disc"}`}>
          {block.items.map((item, itemIndex) => (
            <li key={itemIndex}>{renderInline(item)}</li>
          ))}
        </Tag>
      );
    }
    case "quote":
      return (
        <aside key={index} className="flex flex-col gap-2 rounded-lg border-l-4 border-brand-orange bg-brand-orange/10 px-4 py-3">
          {block.children.map((paragraph, paragraphIndex) => (
            <p key={paragraphIndex}>{renderInline(paragraph)}</p>
          ))}
        </aside>
      );
    case "image":
      return (
        <figure key={index} className="flex flex-col gap-1">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={block.src} alt={block.alt} className="w-full rounded-lg" />
          {block.alt && <figcaption className="text-center text-xs text-white/40">{block.alt}</figcaption>}
        </figure>
      );
    case "rule":
      return <hr key={index} className="border-white/10" />;
  }
}

export function MarkdownPreview({ source }: { source: string }) {
  const blocks = parseMarkdown(source);
  if (blocks.length === 0) return <p className="text-sm text-white/30">Rien à afficher pour l&apos;instant.</p>;
  return <div className="flex flex-col gap-3 text-sm leading-relaxed text-white/80">{blocks.map(renderBlock)}</div>;
}
