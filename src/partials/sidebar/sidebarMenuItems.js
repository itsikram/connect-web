/** Left sidebar / header app launcher menu items (shared with header grid modal). */

import { MENU_APPS } from "../../constants/menuApps";

// Only other companies' own apps (YouTube) keep a colour of their own.
const BRAND_ACCENT = "var(--lg-accent-text, #12c8ea)";

const PLATFORM_NAV_ITEMS = [
  {
    id: "camera",
    label: "Camera",
    to: "/camera",
    icon: "fa-camera",
    accent: BRAND_ACCENT,
  },
  {
    id: "connects",
    label: "Find Connects",
    to: "/connects/",
    icon: "fa-user-plus",
    accent: BRAND_ACCENT,
  },
  {
    id: "watch",
    label: "Watch",
    to: "/watch/",
    icon: "fa-tv",
    accent: BRAND_ACCENT,
  },
  {
    id: "saved-videos",
    label: "Saved Videos",
    to: "/downloads/",
    icon: "fa-film",
    accent: BRAND_ACCENT,
  },
  {
    id: "marketplace",
    label: "Marketplace",
    to: "/marketplace/",
    icon: "fa-store",
    accent: BRAND_ACCENT,
  },
  {
    id: "wallet",
    label: "My Wallet",
    to: "/wallet",
    icon: "fa-coins",
    accent: BRAND_ACCENT,
  },
];

const MENU_APP_ITEMS = MENU_APPS.filter((app) => app.key !== "camera").map(
  (app) => ({
    id: app.key,
    label: app.name,
    to: app.href,
    icon: app.faIcon,
    accent: app.colorA || BRAND_ACCENT,
    flag: app.flag,
  }),
);

const COMING_SOON_ITEMS = [
  {
    id: "memories",
    label: "Memories",
    icon: "fa-clock",
    accent: BRAND_ACCENT,
    disabled: true,
  },
  {
    id: "favourites",
    label: "Favourites",
    icon: "fa-star",
    accent: BRAND_ACCENT,
    disabled: true,
  },
  {
    id: "pages",
    label: "Pages",
    icon: "fa-flag",
    accent: BRAND_ACCENT,
    disabled: true,
  },
  {
    id: "saved",
    label: "Saved",
    icon: "fa-bookmark",
    accent: BRAND_ACCENT,
    disabled: true,
  },
  {
    id: "orders",
    label: "Orders & Payments",
    icon: "fa-credit-card",
    accent: BRAND_ACCENT,
    disabled: true,
  },
];

export const SIDEBAR_MENU_ITEMS = [
  ...PLATFORM_NAV_ITEMS,
  ...MENU_APP_ITEMS,
  {
    id: "menu",
    label: "All Apps",
    to: "/menu/",
    icon: "fa-th-large",
    accent: BRAND_ACCENT,
  },
  ...COMING_SOON_ITEMS,
];
