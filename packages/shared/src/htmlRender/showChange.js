const SKIPPED = "script,style,noscript,template,title";
const plain = (text) => text.replace(/\s+/g, " ").trim();

/** Puts the first of these words that the page shows in the middle of the frame, with a ring. */
export function showChange(texts) {
  if (!Array.isArray(texts)) return;
  const shown = [];
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) {
    const element = walker.currentNode.parentElement;
    const text = plain(walker.currentNode.data);
    if (text && !element.closest(SKIPPED) && element.getClientRects().length > 0)
      shown.push({ element, text });
  }
  for (const wanted of texts) {
    const found = shown.find(({ text }) => typeof wanted === "string" && text.includes(wanted));
    if (!found) continue;
    const { top, height } = found.element.getBoundingClientRect();
    // scrollIntoView would also scroll the app around this frame.
    window.scrollTo({
      left: 0,
      top: scrollY + top - Math.max(0, (innerHeight - height) / 2),
      behavior: "instant",
    });
    const ring = { outline: "3px solid #3b82f6", outlineOffset: "4px" };
    found.element.animate(
      [ring, { ...ring, offset: 0.8 }, { ...ring, outlineColor: "transparent" }],
      5000,
    );
    return;
  }
}
