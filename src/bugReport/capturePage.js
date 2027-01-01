import { pageElements } from "./pageElements";

/*
 * A picture of the page as it is right now, without asking and without the
 * reporter itself. The page is copied into a picture by the browser
 * (modern-screenshot), so it also works on phones, where a site can't take a
 * screenshot. What a site can't copy (a YouTube frame, some videos) stays empty;
 * for those there is captureScreen below (computers) or the phone's own
 * screenshot (Bug reports > Choose a picture).
 */

/** Everything of the reporter carries this attribute and is left out. */
export const REPORTER_ATTRIBUTE = "data-bug-reporter";
// Secret messages are never copied into a picture.
const LEFT_OUT = `[${REPORTER_ATTRIBUTE}], .secure-viewer-backdrop, .app-lock, .custom-toast-container`;
const TIMEOUT_MS = 6000;

const isLeftOut = (node) => node.nodeType === 1 && node.matches?.(LEFT_OUT);

export const toBlob = (canvas, type = "image/jpeg", quality = 0.92) =>
  new Promise((resolve, reject) => {
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("The picture could not be saved."))), type, quality);
  });

const pageColor = () => {
  for (const node of [document.body, document.documentElement]) {
    const color = node && getComputedStyle(node).backgroundColor;
    if (color && !/rgba\(.*, 0\)|transparent/.test(color)) return color;
  }
  return document.documentElement.getAttribute("data-theme") === "light" ? "#ffffff" : "#0b141a";
};

// Pictures that only exist in this page (blob:) can't be loaded again under the
// site's rules, but the page already shows them.
const shownPicture = async (url) => {
  if (!url.startsWith("blob:")) return false;
  const image = Array.from(document.images).find((entry) => entry.currentSrc === url || entry.src === url);
  if (!image?.naturalWidth) return false;
  try {
    const canvas = document.createElement("canvas");
    const scale = Math.min(1, 1200 / image.naturalWidth);
    canvas.width = Math.round(image.naturalWidth * scale);
    canvas.height = Math.round(image.naturalHeight * scale);
    canvas.getContext("2d").drawImage(image, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL("image/png");
  } catch {
    return false;
  }
};

/**
 * Bars that stick while the page scrolls lose their place in the copy, because
 * the copy is not scrolled but moved. Each gets the shift it has on the screen.
 */
function holdStickyParts() {
  const held = [];
  for (const { node } of pageElements({ skip: isLeftOut })) {
    if (getComputedStyle(node).position !== "sticky") continue;
    const before = node.getBoundingClientRect();
    const { position, top, bottom, left, transition } = node.style;
    node.style.setProperty("transition", "none", "important");
    node.style.setProperty("position", "relative", "important");
    node.style.setProperty("top", "0px", "important");
    node.style.setProperty("bottom", "auto", "important");
    node.style.setProperty("left", "0px", "important");
    const after = node.getBoundingClientRect();
    node.style.setProperty("top", `${before.top - after.top}px`, "important");
    node.style.setProperty("left", `${before.left - after.left}px`, "important");
    held.push(() => {
      Object.entries({ position, top, bottom, left, transition }).forEach(([name, value]) => {
        node.style.removeProperty(name);
        if (value) node.style.setProperty(name, value);
      });
    });
  }
  return () => held.reverse().forEach((undo) => undo());
}

/**
 * Everything on the screen and what it lies in. The rest of a long page keeps its
 * boxes (their size is part of the copied style) but not their contents, so a feed
 * that was scrolled for a while is copied as fast as a short page.
 */
function onScreen() {
  const kept = new Set([document.documentElement, document.head, document.body]);
  document.body.querySelectorAll("*").forEach((node) => {
    if (kept.has(node)) return;
    const box = node.getBoundingClientRect();
    if (!box.width || !box.height) return;
    if (box.bottom <= 0 || box.right <= 0 || box.top >= window.innerHeight || box.left >= window.innerWidth) return;
    for (let at = node; at && !kept.has(at); at = at.parentElement) kept.add(at);
  });
  return kept;
}

/** { blob, w, h, elements } of what the window shows. */
export async function capturePage() {
  const width = window.innerWidth;
  const height = window.innerHeight;
  const elements = pageElements({ skip: isLeftOut });
  const { domToCanvas } = await import("modern-screenshot");
  const page = document.documentElement;
  const left = window.scrollX;
  const top = window.scrollY;
  const release = holdStickyParts();
  let canvas;
  try {
    const kept = onScreen();
    canvas = await domToCanvas(page, {
      width,
      height,
      scale: Math.min(2, window.devicePixelRatio || 1),
      backgroundColor: pageColor(),
      timeout: TIMEOUT_MS,
      filter: (node) => !isLeftOut(node) && (!node.parentElement || kept.has(node.parentElement)),
      font: { preferredFormat: "woff2" },
      fetchFn: shownPicture,
      // For boxes that scroll by themselves. The library would shift the page
      // too, and with it the bars that are fixed to the window.
      features: { restoreScrollPosition: true },
      onCloneNode: (copy) => {
        Array.from(copy.children).forEach((child) => child.style?.setProperty("transform", "none"));
      },
      // Moved, not scrolled. `relative` moves the page and leaves fixed bars
      // where they are; a transform would take them along.
      style: { position: "relative", top: `${-top}px`, left: `${-left}px`, overflow: "visible" },
    });
  } finally {
    release();
  }
  return { blob: await toBlob(canvas), w: canvas.width, h: canvas.height, elements };
}

/** Whether this browser can show the site its screen (computers only). */
export const canCaptureScreen = () => typeof navigator.mediaDevices?.getDisplayMedia === "function";

export const askForScreen = (frameRate = 15) =>
  navigator.mediaDevices.getDisplayMedia({
    video: { frameRate, displaySurface: "browser" },
    audio: false,
    // Chrome offers this tab first.
    preferCurrentTab: true,
    selfBrowserSurface: "include",
  });

/** The picture a playing <video> shows now. */
export async function frameOf(video) {
  const canvas = document.createElement("canvas");
  canvas.width = video.videoWidth;
  canvas.height = video.videoHeight;
  if (!canvas.width) throw new Error("The video has no picture yet.");
  canvas.getContext("2d").drawImage(video, 0, 0);
  return { blob: await toBlob(canvas), w: canvas.width, h: canvas.height };
}

/** A picture chosen, pasted or dropped by the person. */
export async function pictureFrom(file) {
  const url = URL.createObjectURL(file);
  try {
    const image = await new Promise((resolve, reject) => {
      const loading = new Image();
      loading.onload = () => resolve(loading);
      loading.onerror = () => reject(new Error("This picture can't be opened."));
      loading.src = url;
    });
    const scale = Math.min(1, 2600 / Math.max(image.naturalWidth, image.naturalHeight));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
    canvas.getContext("2d").drawImage(image, 0, 0, canvas.width, canvas.height);
    return { blob: await toBlob(canvas), w: canvas.width, h: canvas.height };
  } finally {
    URL.revokeObjectURL(url);
  }
}
