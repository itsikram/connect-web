// Uploaded pictures live in Google Drive and are served by the API at
// /api/media/<account>/<file>/<name> in their full upload size. Adding ?w=
// returns a small WebP copy instead, which the CDN and the service worker keep.
//
// Ask for the size a picture is shown at: sizedImage(url, 40) for a 40 px avatar.
// Links that are not ours (Google, Cloudinary, blob:, data:) come back unchanged.

// Same list as the API (server/utils/imageVariants.js). Rounding up here too
// means one address per copy, so a picture is never downloaded twice.
const WIDTHS = [96, 192, 384, 640, 960, 1280, 1920];
const MEDIA_RE = /\/api\/media\/[a-z0-9_-]+\/[a-z0-9_-]{10,}(?:[/?#]|$)/i;
// Files that can never be resized; a name without an extension may be a picture
const NOT_A_PICTURE_RE = /\.(mp4|m4v|mov|webm|mkv|avi|m3u8|mp3|m4a|aac|wav|ogg|oga|opus|flac|pdf|zip|apk|docx?|xlsx?|pptx?|txt|svg)$/i;

const VIDEO_RE = /\.(mp4|m4v|mov|webm|mkv|avi)(?:[?#]|$)/i;

/** True for a link to a video file. A post can hold one where its photo goes. */
export const isVideoFileUrl = (url) => typeof url === "string" && VIDEO_RE.test(url.trim());

const bucket = (pixels) =>
  WIDTHS.find((width) => width >= pixels) || WIDTHS[WIDTHS.length - 1];

/** `url` at no less than `pixels` real pixels wide. */
export const imageAtWidth = (url, pixels) => {
  if (typeof url !== "string" || !(pixels > 0) || !MEDIA_RE.test(url)) return url;
  const [address] = url.split("#");
  const [path, query = ""] = address.split("?");
  if (NOT_A_PICTURE_RE.test(path)) return url;
  const params = new URLSearchParams(query);
  params.set("w", String(bucket(pixels)));
  return `${path}?${params.toString()}`;
};

// Above 2 the extra pixels cannot be seen but cost twice the download
const screenDensity = () =>
  typeof window === "undefined" ? 1 : Math.min(Math.max(window.devicePixelRatio || 1, 1), 2);

/** `url` sized for a box `cssPixels` wide on this screen. */
export const sizedImage = (url, cssPixels) =>
  imageAtWidth(url, Math.round(cssPixels * screenDensity()));

/** `url` sized to fill the screen, or a column at most `maxCssPixels` wide. */
export const screenImage = (url, maxCssPixels = Infinity) => {
  const screenWidth = typeof window === "undefined" ? 1280 : window.innerWidth || 1280;
  return sizedImage(url, Math.min(screenWidth, maxCssPixels));
};
