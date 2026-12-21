// Header search: Connect's own settings, features and screens next to people,
// videos and posts.
import React from "react";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";
import api from "../../api/api";
import HeaderLeft from "./HeaderLeft";

jest.mock("react-redux", () => ({
  shallowEqual: () => true,
  useSelector: (pick) => pick({ profile: { _id: "64b0c0ffee0ddba11ad00001", username: "ann" } }),
}));
jest.mock("../../api/api", () => ({ __esModule: true, default: { get: jest.fn() } }));
jest.mock("../../hooks/useAuth", () => ({ useAuth: () => ({ user: { profile: "64b0c0ffee0ddba11ad00001" } }) }));
const mockFlags = { value: {} };
jest.mock("../../hooks/useFeatureFlags", () => ({
  __esModule: true,
  default: () => mockFlags.value,
  filterByFeatureFlags: (items, flags) => items.filter((item) => !item.flag || flags[item.flag] !== false),
}));
const mockSwitcher = jest.fn();
jest.mock("../../components/accounts/AccountSwitcher", () => ({ openAccountSwitcher: () => mockSwitcher() }));
jest.mock("../../components/UserPP", () => () => null);
jest.mock("./AppMenuModal", () => () => null);
jest.mock("./BrandLogo", () => () => null);

let place;
const Place = () => {
  place = useLocation();
  return null;
};
const onAIAgentOpen = jest.fn();
const open = async () => {
  render(
    <MemoryRouter initialEntries={["/notes"]}>
      <HeaderLeft onAIAgentOpen={onAIAgentOpen} />
      <Place />
    </MemoryRouter>,
  );
  await act(async () => fireEvent.focus(screen.getByRole("combobox")));
};
const box = () => screen.getByRole("combobox");
const type = (value) => act(async () => { fireEvent.change(box(), { target: { value } }); });
const options = () => screen.queryAllByRole("option").map((node) => node.querySelector(".sh-result-label").textContent);
const pick = (name) => act(async () => { fireEvent.click(screen.getAllByRole("option").find((node) => node.querySelector(".sh-result-label").textContent === name)); });
const recents = () => JSON.parse(localStorage.getItem("headerRecentSearches") || "[]").map((item) => item.id);
const people = (...names) => ({ status: 200, data: { users: names.map((fullName, i) => ({ _id: `u${i}`, fullName, username: `user${i}` })) } });

beforeEach(() => {
  jest.clearAllMocks();
  localStorage.clear();
  mockFlags.value = {};
  window.matchMedia = () => ({ matches: false, addEventListener: () => {}, removeEventListener: () => {} });
  api.get.mockResolvedValue({ status: 200, data: {} });
});

test("a setting shows at once, before the server answers, and opens on its row", async () => {
  api.get.mockReturnValue(new Promise(() => {}));
  await open();
  await type("dark mode");
  expect(options()).toEqual(["Theme"]);
  expect(screen.getByText("Settings › Display and sound")).toBeTruthy();
  await pick("Theme");
  expect(`${place.pathname}${place.hash}`).toBe("/settings/preference#themeMode");
  expect(recents()).toEqual(["setting:themeMode"]);
  expect(box().value).toBe("");
});

test("people still come from the server, under the features and settings", async () => {
  api.get.mockResolvedValue(people("Cameron Lee"));
  await open();
  await type("camer");
  await waitFor(() => expect(options()).toEqual(["Camera", "Camera permission", "Face login", "Face mode", "Cameron Lee"]));
  // Arrow keys walk through both lists in the order on screen.
  fireEvent.keyDown(box(), { key: "ArrowUp" });
  await act(async () => { fireEvent.keyDown(box(), { key: "Enter" }); });
  expect(place.pathname).toBe("/user0/");
});

const enter = () => act(async () => { fireEvent.keyDown(box(), { key: "Enter" }); });

test("Enter opens the person, not a setting that only has a related word", async () => {
  api.get.mockResolvedValue(people("Dark Rahman"));
  await open();
  await type("dark");
  expect(options()).toEqual(["Theme"]);
  // Nobody has been looked up yet: it waits instead of guessing.
  await enter();
  expect(place.pathname).toBe("/notes");
  await waitFor(() => expect(options()).toEqual(["Theme", "Dark Rahman"]));
  await enter();
  expect(place.pathname).toBe("/user0/");
});

test("Enter opens a related setting when nobody is found, but never a guess", async () => {
  api.get.mockResolvedValue(people());
  await open();
  await type("pasword");
  await screen.findByText("Did you mean");
  await enter();
  expect(place.pathname).toBe("/notes");
  await type("dark");
  await waitFor(() => expect(document.querySelector(".fa-spin")).toBeNull());
  await enter();
  expect(place.hash).toBe("#themeMode");
});

test("Enter opens the first result", async () => {
  await open();
  await type("ludo");
  await act(async () => { fireEvent.keyDown(box(), { key: "Enter" }); });
  expect(place.pathname).toBe("/ludo-game");
});

test("a long list is shortened until asked for", async () => {
  await open();
  await type("notification");
  expect(options()).toHaveLength(5);
  const more = screen.getByRole("button", { name: /Show all \d+/ });
  const total = Number(more.textContent.match(/\d+/)[0]);
  await act(async () => { fireEvent.click(more); });
  expect(options()).toHaveLength(total);
  await type("notifications");
  expect(options()).toHaveLength(5);
});

test("without a connection the settings can still be found", async () => {
  api.get.mockRejectedValue(new Error("offline"));
  await open();
  await type("password");
  await screen.findByText(/Couldn't load results/);
  expect(options()).toEqual(["Password"]);
});

test("a typing mistake is only guessed at when nothing else was found", async () => {
  api.get.mockResolvedValue(people("Calender Khan"));
  await open();
  await type("calender");
  await waitFor(() => expect(options()).toEqual(["Calender Khan"]));
  api.get.mockResolvedValue({ status: 200, data: {} });
  await type("calendar x");
  await type("calendor");
  await screen.findByText("Did you mean");
  expect(options()).toEqual(["Calendar"]);
});

test("features do what they say", async () => {
  const heard = [];
  const listen = (event) => heard.push(event.type);
  ["openNotificationMenu", "askLogout"].forEach((name) => window.addEventListener(name, listen));
  await open();
  const run = async (query, name) => {
    await act(async () => fireEvent.focus(box()));
    await type(query);
    await pick(name);
  };
  await run("notifications", "Notifications");
  await run("log out", "Log out");
  expect(heard).toEqual(["openNotificationMenu", "askLogout"]);
  await run("switch account", "Switch account");
  expect(mockSwitcher).toHaveBeenCalledTimes(1);
  await run("ai agent", "AI Agent");
  expect(onAIAgentOpen).toHaveBeenCalledTimes(1);
  await run("story", "Add to story");
  expect([place.pathname, place.state]).toEqual(["/ann/", { createStory: true }]);
  await run("my photos", "My photos");
  expect(place.pathname).toBe("/ann/images");
  ["openNotificationMenu", "askLogout"].forEach((name) => window.removeEventListener(name, listen));
});

test("recent searches: private pages stay out, old entries and switched-off features too", async () => {
  localStorage.setItem("headerRecentSearches", JSON.stringify([
    { id: "screen:yt-download", type: "app", label: "YouTube Downloader" },
    { id: "setting:gone", type: "app", label: "Gone" },
    { id: "user-1", type: "user", label: "Rahim", url: "/rahim/" },
    { id: "setting:themeMode", type: "app", label: "Old name" },
  ]));
  mockFlags.value = { ytDownloadEnabled: false };
  await open();
  expect(options()).toEqual(["Rahim", "Theme"]);
  await type("recovery support");
  await pick("Recovery Support");
  expect(place.pathname).toBe("/rehab");
  expect(recents()).not.toContain("screen:rehab");
});
