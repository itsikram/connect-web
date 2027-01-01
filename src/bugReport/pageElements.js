/*
 * What is on the page at the moment of the picture: the box and a short name of
 * every visible element. A mark then says which part of the page it is on
 * ("button.send-message "Send" in div.chat-footer"), which leads straight to the
 * code, and a tap without dragging can take the element's own box.
 */

const MAX_ELEMENTS = 2500;
const SKIP = new Set(["SCRIPT", "STYLE", "NOSCRIPT", "TEMPLATE", "META", "LINK", "HEAD", "BR"]);
// Class names that say nothing about where the code is.
const DULL = /^(fa[srlbd]?|fa-.*|d-.*|[mp][trblxy]?-\d|w-\d+|row|col(-.*)?|text-.*|is-.*|active|show)$/;

const oneLine = (value) => String(value || "").replace(/\s+/g, " ").trim();

const selectorOf = (node) => {
  const tag = node.tagName.toLowerCase();
  if (node.id && !/\d{4,}|^:/.test(node.id)) return `${tag}#${node.id}`;
  const names = Array.from(node.classList || [])
    .filter((name) => !DULL.test(name))
    .slice(0, 2);
  return names.length ? `${tag}.${names.join(".")}` : tag;
};

const hasName = (node) => /[.#]/.test(selectorOf(node));

/** Never what somebody typed into a field, only the field's own label. */
const labelOf = (node) => {
  const label = oneLine(
    node.getAttribute("aria-label") || node.getAttribute("title") || node.getAttribute("placeholder") || node.getAttribute("alt"),
  );
  if (label) return label.slice(0, 40);
  if (/^(INPUT|TEXTAREA|SELECT)$/.test(node.tagName) || node.isContentEditable) return "";
  const text = node.childElementCount <= 3 ? oneLine(node.textContent) : "";
  return text.length <= 60 ? text.slice(0, 40) : "";
};

export const describeElement = (target) => {
  if (!target?.tagName) return "";
  // The picture in a button says nothing, the button does.
  const drawing = /^(i|svg|path|g|circle)$/i.test(target.tagName);
  const node = (drawing && target.closest("button, a, [role=button]")) || target;
  let parent = node.parentElement;
  while (parent && parent !== document.body && !hasName(parent)) parent = parent.parentElement;
  const label = labelOf(node);
  const inside = parent && parent !== document.body ? ` in ${selectorOf(parent)}` : "";
  return `${selectorOf(node)}${label ? ` "${label}"` : ""}${inside}`;
};

/** Boxes as fractions of the window, parents before children. */
export function pageElements({ root = document.body, skip } = {}) {
  const width = window.innerWidth || 1;
  const height = window.innerHeight || 1;
  const found = [];
  const walk = (node) => {
    if (found.length >= MAX_ELEMENTS || SKIP.has(node.tagName) || skip?.(node)) return;
    const box = node.getBoundingClientRect();
    const inView = box.right > 0 && box.bottom > 0 && box.left < width && box.top < height;
    if (inView && box.width >= 4 && box.height >= 4) {
      const left = Math.max(0, box.left);
      const top = Math.max(0, box.top);
      found.push({
        node,
        x: left / width,
        y: top / height,
        w: (Math.min(width, box.right) - left) / width,
        h: (Math.min(height, box.bottom) - top) / height,
      });
    }
    // Children can lie outside their parent's box, but not when it has no size at all.
    if (inView || box.width === 0 || box.height === 0 || node.childElementCount < 40) {
      if (!(node instanceof SVGElement)) Array.from(node.children).forEach(walk);
    }
  };
  if (root) walk(root);
  return found;
}

const overlap = (a, b) => {
  const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
  const h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
  return w > 0 && h > 0 ? w * h : 0;
};

/** The element a drawn box fits best. */
export function elementInBox(elements, box) {
  let best = null;
  let bestScore = 0;
  for (const element of elements || []) {
    const common = overlap(element, box);
    if (!common) continue;
    const score = common / (element.w * element.h + box.w * box.h - common);
    // Of two equal boxes the inner one says more.
    if (score > 0 && score >= bestScore) {
      best = element;
      bestScore = score;
    }
  }
  return best;
}

/** The smallest element under a tap that is still big enough to see. */
export function elementAtPoint(elements, x, y) {
  const width = window.innerWidth || 1;
  const height = window.innerHeight || 1;
  let best = null;
  for (const element of elements || []) {
    if (x < element.x || y < element.y || x > element.x + element.w || y > element.y + element.h) continue;
    if (element.w * width < 16 || element.h * height < 12) continue;
    if (!best || element.w * element.h <= best.w * best.h) best = element;
  }
  return best;
}
