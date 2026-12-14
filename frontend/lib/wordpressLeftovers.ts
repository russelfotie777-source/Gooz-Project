/**
 * URLs of the old WordPress site that have no equivalent here and never
 * will: dated blog posts (demo "lorem ipsum" articles), category/tag
 * archives, the sample page, the feed, WordPress's own folders. proxy.ts
 * answers them 410 Gone, which tells search engines the page was removed on
 * purpose: they drop it faster than a 404, which they keep retrying.
 *
 * Products, categories, brands and pages of the old shop are not here: they
 * redirect to their new URL (lib/legacy-redirects.json, next.config.ts).
 */
const WORDPRESS_LEFTOVER =
  /^\/(?:\d{4}\/\d{2}(?:\/|$)|(?:category|tag)(?:\/|$)|sample-page\/?$|feed\/?$|comments\/feed\/?$|wp-(?:admin|content|includes|json)(?:\/|$))/;

export function isWordPressLeftover(pathname: string): boolean {
  return WORDPRESS_LEFTOVER.test(pathname);
}
