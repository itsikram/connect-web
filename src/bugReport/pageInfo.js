/* What a report says about the page and the device, and the last errors. */

const MAX_ERRORS = 5;
const ERROR_AGE_MS = 5 * 60 * 1000;
let errors = [];
let watching = false;

// Addresses can carry tokens after the "?".
const withoutQuery = (value) => String(value || "").replace(/(https?:\/\/[^\s?#]+|\/[^\s?#]*)[?#][^\s]*/g, "$1");

export function noteError(text) {
  const line = withoutQuery(text).replace(/\s+/g, " ").trim().slice(0, 220);
  if (!line) return;
  errors = [...errors.filter((entry) => entry.line !== line), { line, at: Date.now() }].slice(-MAX_ERRORS);
}

export const recentErrors = (now = Date.now()) =>
  errors.filter((entry) => now - entry.at < ERROR_AGE_MS).map((entry) => entry.line);

export const clearErrors = () => {
  errors = [];
};

/** Remembers faults of the page while the bug button is on. */
export function watchErrors(api) {
  if (watching) return;
  watching = true;
  window.addEventListener("error", (event) => {
    if (!event.message) return;
    const file = String(event.filename || "").split("/").pop();
    noteError(`${event.message}${file ? ` (${file}:${event.lineno || 0})` : ""}`);
  });
  window.addEventListener("unhandledrejection", (event) => {
    noteError(`Not handled: ${event.reason?.message || event.reason || "unknown"}`);
  });
  api?.interceptors?.response?.use(undefined, (error) => {
    if (error?.code !== "ERR_CANCELED") {
      const method = String(error?.config?.method || "get").toUpperCase();
      noteError(`${method} ${error?.config?.url || ""}: ${error?.response?.status || error?.message || "failed"}`);
    }
    return Promise.reject(error);
  });
}

const browserName = (ua) => {
  const known = [
    [/Edg(?:e|A|iOS)?\/(\d+)/, "Edge"],
    [/OPR\/(\d+)/, "Opera"],
    [/SamsungBrowser\/(\d+)/, "Samsung Internet"],
    [/(?:Firefox|FxiOS)\/(\d+)/, "Firefox"],
    [/(?:Chrome|CriOS)\/(\d+)/, "Chrome"],
    [/Version\/(\d+)[^ ]* (?:Mobile\/\S+ )?Safari/, "Safari"],
  ];
  for (const [pattern, name] of known) {
    const match = ua.match(pattern);
    if (match) return `${name} ${match[1]}`;
  }
  return "browser";
};

const systemName = (ua) => {
  if (/iPhone|iPad|iPod/.test(ua)) return `iPhone/iPad iOS ${(ua.match(/OS (\d+[_\d]*)/)?.[1] || "").replace(/_/g, ".")}`.trim();
  if (/Android/.test(ua)) return `Android ${ua.match(/Android (\d+)/)?.[1] || ""}`.trim();
  if (/Windows/.test(ua)) return "Windows";
  if (/Mac OS X/.test(ua)) return "Mac";
  return /Linux/.test(ua) ? "Linux" : "";
};

export function pageInfo() {
  const ua = navigator.userAgent || "";
  const theme = document.documentElement.getAttribute("data-theme") || document.body?.getAttribute("data-theme");
  const installed = window.matchMedia?.("(display-mode: standalone)")?.matches || navigator.standalone;
  return {
    platform: "Website",
    page: window.location.pathname,
    title: "",
    device: [
      browserName(ua),
      systemName(ua),
      `window ${window.innerWidth}x${window.innerHeight}`,
      theme ? `${theme} theme` : "",
      installed ? "installed on the home screen" : "",
      navigator.onLine === false ? "offline" : "",
    ]
      .filter(Boolean)
      .join(", "),
    errors: recentErrors(),
  };
}
