const routeLoaders = [
  { matches: (path) => path === "/menu" || path === "/menu/", load: () => import("../pages/Menu") },
  { matches: (path) => path === "/connects" || path.startsWith("/connects/"), load: () => import("../pages/Connects") },
  { matches: (path) => path === "/watch" || path.startsWith("/watch/"), load: () => import("../pages/Video.js") },
  { matches: (path) => path === "/message" || path.startsWith("/message/"), load: () => import("../pages/Message") },
  { matches: (path) => path === "/settings" || path.startsWith("/settings/"), load: () => import("../pages/Settings") },
  { matches: (path) => path === "/portfolio" || path.startsWith("/portfolio/"), load: () => import("../pages/portfolio/PortfolioContainer.js") },
  { matches: (path) => path === "/downloads" || path.startsWith("/downloads/"), load: () => import("../pages/SavedVideos.js") },
  { matches: (path) => path === "/camera", load: () => import("../pages/Camera.js") },
  { matches: (path) => path === "/ludo-game" || path.startsWith("/ludo-game/"), load: () => import("../pages/ludo") },
  { matches: (path) => path === "/chess-game" || path.startsWith("/chess-game/"), load: () => import("../pages/chess") },
  { matches: (path) => path === "/carrom-game" || path.startsWith("/carrom-game/"), load: () => import("../pages/carrom") },
  { matches: (path) => path === "/chor-police-game" || path.startsWith("/chor-police-game/"), load: () => import("../pages/parlor/ChorPoliceGame") },
  { matches: (path) => path === "/call-break-game" || path.startsWith("/call-break-game/"), load: () => import("../pages/parlor/CallBreakGame") },
  { matches: (path) => path === "/pool-game" || path.startsWith("/pool-game/"), load: () => import("../pages/parlor/PoolGame") },
  { matches: (path) => path === "/notes", load: () => import("../pages/Notes.js") },
  { matches: (path) => path === "/tasks", load: () => import("../pages/Tasks.js") },
  { matches: (path) => path === "/timer", load: () => import("../pages/FocusTimer.js") },
  { matches: (path) => path === "/flashcards", load: () => import("../pages/Flashcards.js") },
  { matches: (path) => path === "/calendar", load: () => import("../pages/Calendar.js") },
  { matches: (path) => path === "/habits", load: () => import("../pages/Habits.js") },
  { matches: (path) => path === "/emotion-detector", load: () => import("../pages/EmotionDetector.js") },
  { matches: (path) => path === "/heart-rate", load: () => import("../pages/HeartRate.js") },
  { matches: (path) => path === "/blood-pressure", load: () => import("../pages/BloodPressure.js") },
  { matches: (path) => path === "/health" || path.startsWith("/health/"), load: () => import("../pages/Health.js") },
  { matches: (path) => path === "/rehab" || path.startsWith("/rehab/"), load: () => import("../pages/recovery/RecoveryRoutes") },
];

const prefetchedRoutes = new Set();

export const prefetchRoute = (href) => {
  if (!href || typeof window === "undefined") return;

  let pathname;
  try {
    pathname = new URL(href, window.location.origin).pathname;
  } catch (_error) {
    return;
  }

  const route = routeLoaders.find(({ matches }) => matches(pathname));
  if (!route || prefetchedRoutes.has(route.load)) return;

  prefetchedRoutes.add(route.load);
  route.load().catch(() => {
    // A failed prefetch must not interfere with normal navigation.
    prefetchedRoutes.delete(route.load);
  });
};

export const prefetchNavigationTarget = (event) => {
  const anchor = event.target?.closest?.("a[href]");
  if (!anchor || anchor.target === "_blank" || anchor.hasAttribute("download")) return;
  prefetchRoute(anchor.href);
};
