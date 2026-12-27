import { getNotificationLink } from "./notificationUtils";

jest.mock("../api/api", () => ({ __esModule: true, default: {} }));

const post = "a".repeat(24);

it.each([
  [{ link: "/message/cat" }, "/message/cat"],
  [{ link: "/search?q=a b#top" }, "/search?q=a%20b#top"],
  [{ link: `/post/${post}` }, `/post/${post}`],
  [{ type: "connectReq", data: { senderId: "ann" } }, "/ann"],
  [{ type: "chess_invite", data: { gameId: "g/1" } }, "/chess-game/g%2F1"],
  [{ link: `${window.location.origin}/settings` }, "/settings"],
  [{}, "/"],
])("opens a page of Connect: %j", (notification, path) => {
  expect(getNotificationLink(notification)).toBe(path);
});

it.each(["https://evil.test/login", "//evil.test", "/\\evil.test", "\\\\evil.test", "javascript:alert(1)", "data:text/html,x"])(
  "never opens another site: %s",
  (link) => {
    expect(getNotificationLink({ link })).toBe("/");
    expect(getNotificationLink({ type: "connectReq", data: { senderId: link } })).not.toMatch(/^\/[/\\]|^[a-z]+:/i);
  },
);
