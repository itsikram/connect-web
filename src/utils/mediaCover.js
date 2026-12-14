/**
 * Cover art for the player in the notification bar and on the lock screen: the
 * track's thumbnail as a clean square, with Connect's logo in the corner.
 * Drawn on the device, so it also works offline. The app draws the same cover
 * (expo-connect-app/src/lib/mediaCover.ts).
 */
import { useEffect, useState } from "react";
import badgeUrl from "../assets/images/cover-badge.png";
import { loadThumbnail } from "./mediaThumbnails";

const SIZE = 512;
// Small and low enough to fall outside the wide strip that newer Android
// versions cut from the middle, instead of showing there half.
const BADGE = 108;
const BADGE_MARGIN = 20;
const GRID = 48;
const DARK = 26;
const MAX_COVERS = 24;

const covers = new Map(); // thumbnail -> data URL, oldest use first
const pending = new Map();
let badge = null;

/**
 * Where the picture is in a thumbnail, without black bars, as fractions.
 * `pixels` is the thumbnail squeezed into GRID x GRID RGBA pixels.
 */
export const pictureArea = (pixels) => {
  const isDark = (x, y) => {
    const i = (y * GRID + x) * 4;
    return Math.max(pixels[i], pixels[i + 1], pixels[i + 2]) <= DARK;
  };
  // Bars come in pairs, so the thinner of the two sides counts.
  const bar = (lineIsDark) => {
    let first = 0;
    let last = 0;
    while (first < GRID && lineIsDark(first)) first += 1;
    while (last < GRID && lineIsDark(GRID - 1 - last)) last += 1;
    const size = Math.min(first, last);
    // More than this is a dark picture. One line extra for the blurred edge.
    return size === 0 || size > GRID * 0.35 ? 0 : (size + 1) / GRID;
  };
  const cells = Array.from({ length: GRID }, (_, i) => i);
  const top = bar((y) => cells.every((x) => isDark(x, y)));
  const left = bar((x) => cells.every((y) => isDark(x, y)));
  return { x: left, y: top, width: 1 - 2 * left, height: 1 - 2 * top };
};

/** The square to show: the middle, or the upper part of a tall picture. */
export const squareIn = (area, width, height) => {
  const w = area.width * width;
  const h = area.height * height;
  const size = Math.min(w, h);
  return {
    x: area.x * width + (w - size) / 2,
    y: area.y * height + (h - size) * (h > w ? 0.35 : 0.5),
    size,
  };
};

const loadImage = (src) =>
  new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("Could not read the picture"));
    image.src = src;
  });

const newCanvas = (size) => {
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  return canvas;
};

const draw = async (blob) => {
  const url = URL.createObjectURL(blob);
  try {
    if (!badge) badge = loadImage(badgeUrl);
    const [picture, logo] = await Promise.all([
      loadImage(url),
      badge.catch((error) => {
        badge = null;
        throw error;
      }),
    ]);
    const { naturalWidth: width, naturalHeight: height } = picture;

    const sample = newCanvas(GRID).getContext("2d", {
      willReadFrequently: true,
    });
    sample.drawImage(picture, 0, 0, GRID, GRID);
    const from = squareIn(
      pictureArea(sample.getImageData(0, 0, GRID, GRID).data),
      width,
      height,
    );

    const canvas = newCanvas(SIZE);
    const context = canvas.getContext("2d");
    context.imageSmoothingQuality = "high";
    context.fillStyle = "#131a1d"; // behind see-through pictures
    context.fillRect(0, 0, SIZE, SIZE);
    context.drawImage(
      picture,
      from.x,
      from.y,
      from.size,
      from.size,
      0,
      0,
      SIZE,
      SIZE,
    );

    const shade = context.createLinearGradient(0, SIZE * 0.6, 0, SIZE);
    shade.addColorStop(0, "rgba(0,0,0,0)");
    shade.addColorStop(1, "rgba(0,0,0,0.42)");
    context.fillStyle = shade;
    context.fillRect(0, SIZE * 0.6, SIZE, SIZE * 0.4);

    context.shadowColor = "rgba(0,0,0,0.45)";
    context.shadowBlur = 16;
    context.shadowOffsetY = 4;
    const corner = SIZE - BADGE - BADGE_MARGIN;
    context.drawImage(logo, corner, corner, BADGE, BADGE);
    // A data URL: the system reads it, also after this page was put to sleep.
    return canvas.toDataURL("image/jpeg", 0.9);
  } finally {
    URL.revokeObjectURL(url);
  }
};

const readCover = (thumbnail) => {
  const cover = covers.get(thumbnail);
  if (cover) {
    covers.delete(thumbnail);
    covers.set(thumbnail, cover);
  }
  return cover || "";
};

/** Draws a thumbnail's cover ahead of time; "" when that is not possible. */
export const prepareCover = (thumbnail) => {
  if (!thumbnail) return Promise.resolve("");
  const ready = readCover(thumbnail);
  if (ready) return Promise.resolve(ready);
  if (!pending.has(thumbnail)) {
    const job = loadThumbnail(thumbnail)
      .then((blob) => (blob ? draw(blob) : ""))
      .then((cover) => {
        if (cover) covers.set(thumbnail, cover);
        while (covers.size > MAX_COVERS) {
          covers.delete(covers.keys().next().value);
        }
        return cover;
      })
      .catch(() => "")
      .finally(() => pending.delete(thumbnail));
    pending.set(thumbnail, job);
  }
  return pending.get(thumbnail);
};

const image = (src, size, type) => ({
  src: new URL(src, window.location.origin).toString(),
  sizes: `${size}x${size}`,
  ...(type ? { type } : {}),
});

const LOGOS = ["/logo512.png", "/logo192.png"];

/** MediaMetadata artwork for a track: its cover, or the closest thing to it. */
export const artworkFor = (thumbnail, cover) => {
  if (cover) return [image(cover, SIZE, "image/jpeg")];
  const logos = [
    image(LOGOS[0], 512, "image/png"),
    image(LOGOS[1], 192, "image/png"),
  ];
  try {
    return thumbnail ? [image(thumbnail, SIZE), ...logos] : logos;
  } catch (_) {
    return logos;
  }
};

/** The cover of `thumbnail`, or "" until it is drawn. */
export const useMediaCover = (thumbnail) => {
  const [drawn, setDrawn] = useState({ thumbnail: "", cover: "" });
  useEffect(() => {
    if (!thumbnail || readCover(thumbnail)) return undefined;
    let current = true;
    prepareCover(thumbnail).then((cover) => {
      if (current && cover) setDrawn({ thumbnail, cover });
    });
    return () => {
      current = false;
    };
  }, [thumbnail]);
  if (!thumbnail) return "";
  return (
    covers.get(thumbnail) ||
    (drawn.thumbnail === thumbnail ? drawn.cover : "")
  );
};
