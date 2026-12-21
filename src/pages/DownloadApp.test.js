import fs from "fs";
import path from "path";
import React from "react";
import { createRoot } from "react-dom/client";
import { act } from "react-dom/test-utils";
import { MemoryRouter } from "react-router-dom";
import axios from "axios";
import DownloadApp from "./DownloadApp";

jest.mock("axios", () => ({ __esModule: true, default: { get: jest.fn() } }));

test("#install-help is scrolled to again once the version list above it has loaded", async () => {
  global.IS_REACT_ACT_ENVIRONMENT = true;
  window.location.hash = "#install-help";
  const seen = [];
  HTMLElement.prototype.scrollIntoView = function () {
    seen.push([this.id, document.querySelectorAll(".download-app-version").length]);
  };
  axios.get.mockImplementation(async (url) => ({
    data: url.endsWith("/apk-versions") ? { versions: [{ id: "1", version: "2.4.11", url: "x" }] } : {},
  }));

  const host = document.body.appendChild(document.createElement("div"));
  const root = createRoot(host);
  await act(async () => {
    root.render(<MemoryRouter><DownloadApp /></MemoryRouter>);
  });

  expect(seen[seen.length - 1]).toEqual(["install-help", 1]);
  act(() => root.unmount());
});

// The page once used classes from Menu.css. A Menu redesign removed them and the
// download cards turned into plain links, so the page now has to bring its own.
test("every class on the page has a rule in DownloadApp.css", async () => {
  global.IS_REACT_ACT_ENVIRONMENT = true;
  const css = fs.readFileSync(path.join(__dirname, "DownloadApp.css"), "utf8");
  axios.get.mockImplementation(async (url) => ({
    data: url.endsWith("/apk-versions")
      ? { versions: [{ id: "1", version: "2.4.16", latest: true, url: "x" }, { id: "2", version: "2.4.11", url: "y" }] }
      : { apkUrl: "x", appVersion: "2.4.16" },
  }));

  const host = document.body.appendChild(document.createElement("div"));
  const root = createRoot(host);
  await act(async () => {
    root.render(<MemoryRouter><DownloadApp /></MemoryRouter>);
  });

  const used = new Set();
  host.querySelectorAll("[class]").forEach((el) => el.classList.forEach((c) => used.add(c)));
  const missing = [...used].filter((c) => !/^fa[bs]?(-|$)/.test(c) && !new RegExp(`\\.${c}(?![\\w-])`).test(css));
  expect(used.has("download-app-card")).toBe(true);
  expect(missing).toEqual([]);
  act(() => root.unmount());
});

// The admin panel's iPhone link may be the profile itself. As a plain link it
// opened in a new tab with no check and no second try.
test.each([
  ["https://connect-bd.online/connect.mobileconfig", "BUTTON"],
  ["https://onlinestorefrontsigns.com/api/connect/ios-profile", "BUTTON"],
  ["https://example.com/connect.ipa", "A"],
])("on an iPhone the iOS card for %s is a %s", async (ipaUrl, tag) => {
  global.IS_REACT_ACT_ENVIRONMENT = true;
  const { userAgent } = window.navigator;
  Object.defineProperty(window.navigator, "userAgent", { value: "Mozilla/5.0 (iPhone) Safari/604.1", configurable: true });
  axios.get.mockImplementation(async (url) => ({
    data: url.endsWith("/apk-versions") ? { versions: [] } : { apkUrl: "x", ipaUrl, appVersion: "2.4.16" },
  }));

  const host = document.body.appendChild(document.createElement("div"));
  const root = createRoot(host);
  await act(async () => {
    root.render(<MemoryRouter><DownloadApp /></MemoryRouter>);
  });

  expect(host.textContent).toContain("Latest version 2.4.16");
  expect(host.querySelector(".download-app-card.is-ios").tagName).toBe(tag);
  act(() => root.unmount());
  Object.defineProperty(window.navigator, "userAgent", { value: userAgent, configurable: true });
});
