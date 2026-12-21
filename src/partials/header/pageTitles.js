import { MENU_APPS } from "../../constants/menuApps";

// Pages that are not in the Menu's app list.
const OTHER_PAGES = [
  { href: "/wallet", name: "Wallet" },
  { href: "/marketplace", name: "Marketplace" },
  { href: "/downloads", name: "Saved videos" },
  { href: "/download-app", name: "Get the app" },
  { href: "/search", name: "Search" },
  { href: "/post", name: "Post" },
  { href: "/watch", name: "Video" },
  { href: "/story", name: "Story" },
  { href: "/about", name: "About" },
  { href: "/privacy", name: "Privacy" },
  { href: "/privacy-policy", name: "Privacy" },
  { href: "/terms", name: "Terms" },
  { href: "/terms-of-service", name: "Terms" },
  { href: "/delete-account", name: "Delete account" },
  { href: "/child-safety", name: "Child safety" },
];

/**
 * The name the phone header shows for a page once you scroll into it, or ""
 * for pages without a fixed name (someone's profile, for example).
 */
export const pageTitleFor = (pathname) => {
  const path = String(pathname || "/").replace(/\/+$/, "") || "/";
  const page = [...MENU_APPS, ...OTHER_PAGES].find(
    ({ href }) => href && (path === href || path.startsWith(`${href}/`)),
  );
  return page?.name || "";
};
