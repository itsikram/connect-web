import { isAdPage } from "./adsense";

const visitor = { publicApp: false, signedIn: false };

it("shows ads to visitors on content pages only", () => {
  ["/about", "/download-app", "/privacy-policy/", "/portfolio/blogs"].forEach((path) =>
    expect(isAdPage(path, visitor)).toBe(true),
  );
  ["/login", "/signup", "/reset-password/abc", "/message/1"].forEach((path) =>
    expect(isAdPage(path, visitor)).toBe(false),
  );
  expect(isAdPage("/", { publicApp: true, signedIn: false })).toBe(true);
});

it("never shows ads to someone who is signed in", () => {
  ["/", "/about", "/portfolio", "/message/1"].forEach((path) =>
    expect(isAdPage(path, { publicApp: false, signedIn: true })).toBe(false),
  );
});
