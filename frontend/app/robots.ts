import type { MetadataRoute } from "next";
import { SITE_URL } from "@/lib/siteUrl";

// No Disallow for the account/session pages (cart, checkout, compte,
// connexion...) on purpose: each of them already sends a noindex robots tag
// (see their page.tsx/layout.tsx), and a crawler blocked here never fetches
// the page, so never sees that noindex — Google can then still list the bare
// URL ("Indexed, though blocked by robots.txt") when other pages link to it,
// which the header and footer do on every page. Crawlable + noindex is what
// actually keeps them out of search results.

// Standard crawlers pick these up under the "*" rule already — the named
// entries below are just to make explicit (for anyone reading this file, or
// any bot that treats an explicit mention differently from silence) that AI
// crawlers/answer engines are deliberately welcome here, not blocked by a
// leftover boilerplate rule.
const AI_USER_AGENTS = [
  "GPTBot",
  "ChatGPT-User",
  "OAI-SearchBot",
  "ClaudeBot",
  "Claude-Web",
  "anthropic-ai",
  "PerplexityBot",
  "Perplexity-User",
  "Google-Extended",
  "Amazonbot",
  "CCBot",
];

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      { userAgent: "*", allow: "/" },
      { userAgent: AI_USER_AGENTS, allow: "/" },
    ],
    sitemap: `${SITE_URL}/sitemap.xml`,
  };
}
