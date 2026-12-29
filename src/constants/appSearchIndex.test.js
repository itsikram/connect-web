import fs from "fs";
import path from "path";
import { MENU_SECTIONS } from "./menuSections";
import { SETTINGS_NAV } from "./settingsNav";
import { buildAppSearchItems } from "./appSearchIndex";
import { searchAppItems, suggestAppItems } from "../utils/appSearch";

const items = buildAppSearchItems((page) => `/rahim/${page}`);
const labels = (query) => searchAppItems(items, query).map((item) => `${item.kind}: ${item.label}`);
const first = (query) => labels(query)[0];
const read = (...parts) => fs.readFileSync(path.join(__dirname, "..", ...parts), "utf8");

describe("the list", () => {
  test("every item is complete and has its own id", () => {
    expect(new Set(items.map((item) => item.id)).size).toBe(items.length);
    for (const item of items) {
      expect(item).toMatchObject({ type: "app", kind: expect.any(String), label: expect.any(String), sublabel: expect.any(String), icon: expect.stringMatching(/^fa[bs] fa-/) });
      expect(item.colors).toHaveLength(2);
      expect(Boolean(item.url) !== Boolean(item.action)).toBe(true);
    }
  });

  test("holds every Menu tile and every Settings section", () => {
    const urls = items.map((item) => item.url);
    MENU_SECTIONS.flatMap((section) => section.items).forEach((tile) => expect(urls).toContain(tile.href));
    SETTINGS_NAV.forEach((section) => expect(urls).toContain(section.to));
  });

  test("every page it opens is a route in Main.js", () => {
    const main = read("pages", "Main.js");
    const routes = [...main.matchAll(/path="([^"]+)"/g)].map((match) => match[1].replace(/^\/|\/$/g, ""));
    const sub = `${read("pages", "fitness", "FitnessRoutes.js")}${read("pages", "recovery", "RecoveryRoutes.js")}`;
    for (const { url } of items) {
      if (!url || url.startsWith("/rahim/")) continue;
      const [root, page] = url.split(/[?#]/)[0].replace(/^\/|\/$/g, "").split("/");
      if (!root) continue; // Home
      expect(routes.some((route) => route === root || route === `${root}/*`)).toBe(true);
      if (page) expect(routes.includes(page) || sub.includes(`path="${page}"`)).toBe(true);
    }
  });

  test("every action is carried out by the header", () => {
    const header = read("partials", "header", "HeaderLeft.js");
    items.filter((item) => item.action).forEach((item) => expect(header).toContain(`case "${item.action}":`));
  });

  test("recovery pages are never kept in recent searches", () => {
    const recovery = items.filter((item) => item.url?.startsWith("/rehab"));
    expect(recovery.length).toBeGreaterThan(5);
    recovery.forEach((item) => expect(item.private).toBe(true));
  });
});

describe("searching", () => {
  test.each([
    ["dark mode", "Setting: Theme"],
    ["turn on dark mode", "Setting: Theme"],
    ["change my password", "Setting: Password"],
    ["how to delete my account", "Setting: Delete account"],
    ["fingerprint", "Setting: Lock Connect"],
    ["ringtone", "Setting: Ringtone"],
    ["wallpaper", "Setting: Chat background"],
    ["Who can see", "Setting: Who can see your posts"],
    ["im typing", "Setting: Show when I'm typing"],
    ["face login", "Setting: Face login"],
    ["ludo", "Screen: Ludo Game"],
    ["chess", "Screen: Chess Game"],
    ["carrom", "Screen: Carrom Game"],
    ["carom", "Screen: Carrom Game"],
    ["striker", "Screen: Carrom Game"],
    ["ক্যারম", "Screen: Carrom Game"],
    ["call", "Feature: Voice and video calls"],
    ["call break", "Screen: Call Break"],
    ["bp", "Screen: Blood Pressure"],
    ["todo", "Screen: Tasks"],
    ["music", "Screen: Media Player"],
    ["friend request", "Screen: Connect requests"],
    ["log out", "Feature: Log out"],
    ["logout", "Feature: Log out"],
    ["new post", "Feature: Create post"],
    ["settings", "Screen: Settings"],
    ["privacy settings", "Settings: Privacy settings"],
    ["পাসওয়ার্ড", "Setting: Password"],
    ["ক্যামেরা", "Screen: Camera"],
  ])("%s → %s", (query, expected) => expect(first(query)).toBe(expected));

  test("a section's name lists the settings in it", () => {
    expect(labels("privacy")).toEqual(
      expect.arrayContaining(["Settings: Privacy settings", "Setting: Who can see your posts", "Setting: Share my location"]),
    );
  });

  test("one letter only looks at names", () => {
    searchAppItems(items, "n").forEach((item) =>
      expect(item.label.toLowerCase().split(/\W+/).some((word) => word.startsWith("n"))).toBe(true),
    );
  });

  test("names, hashtags and handles are left to people and posts", () => {
    ["Rahim", "Sadia Islam", "#settings", "@camera", "", "   ", "???"].forEach((query) => expect(labels(query)).toEqual([]));
  });

  test("a typing mistake still finds it", () => {
    const suggest = (query) => suggestAppItems(items, query)[0]?.label;
    expect(suggest("pasword")).toBe("Password");
    expect(suggest("langauge")).toBe("Voice language");
    expect(suggest("calender")).toBe("Calendar");
    expect(suggest("notificaton")).toBe("Notifications");
    expect(suggestAppItems(items, "Rahim")).toEqual([]);
    expect(suggestAppItems(items, "xyz")).toEqual([]);
  });
});
