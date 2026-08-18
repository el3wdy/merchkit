import { getPattern } from "isbot";

// Shopify authenticate.admin() uses isbot() and returns 410 for matches.
// isbot 5 treats `Cursor/` as a crawler, so Cursor Simple Browser cannot
// open the embedded app. Allow that desktop UA; keep real bots blocked.
const compiled = getPattern();
const matchesBot = compiled.test.bind(compiled);

compiled.test = function allowCursorBrowser(userAgent: string) {
  if (typeof userAgent === "string" && /\bCursor\//i.test(userAgent)) {
    return false;
  }
  return matchesBot(userAgent);
};
