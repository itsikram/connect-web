import { fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import NotificationMenu from "./NotificationMenu";
import { getNotificationDisplayParts, getNotificationLink } from "../../utils/notificationUtils";
import { markInviteHandled } from "../../utils/ludoInviteUtils";
import { markChessInviteHandled } from "../../utils/chessInviteUtils";
import { markCarromInviteHandled } from "../../utils/carromInviteUtils";

jest.mock("../../api/api", () => ({ __esModule: true, default: { post: jest.fn(() => Promise.resolve({ status: 200 })) } }));

const GAMES = [
  ["ludo", "Ludo", "/ludo-game", "fa-dice", markInviteHandled],
  ["chess", "Chess", "/chess-game", "fa-chess", markChessInviteHandled],
  ["carrom", "Carrom", "/carrom-game", "fa-carrom", markCarromInviteHandled],
];

const onClose = jest.fn();
const show = (props) =>
  render(
    <MemoryRouter>
      <NotificationMenu profileId="me" dispatch={() => {}} onClose={onClose} {...props} />
    </MemoryRouter>,
  );
const rows = () => screen.queryAllByRole("listitem");

const saved = (key, extra) => ({
  _id: `n-${key}`,
  type: `${key}_invite`,
  isSeen: false,
  timestamp: new Date().toISOString(),
  text: "Ann invited you",
  data: { gameId: "g1", inviterId: "ann" },
  ...extra,
});

beforeEach(() => {
  onClose.mockClear();
  sessionStorage.clear();
  localStorage.clear();
});

describe.each(GAMES)("%s", (key, name, path, icon, markHandled) => {
  const hooks = { accept: `accept${name}InviteFromHeader`, decline: `decline${name}InviteFromHeader` };
  const invite = { gameId: "g1", from: "ann", name: "Ann", avatar: "ann.webp", ts: Date.now() };

  beforeEach(() => {
    window[hooks.accept] = jest.fn();
    window[hooks.decline] = jest.fn();
  });
  afterEach(() => {
    delete window[hooks.accept];
    delete window[hooks.decline];
  });

  test("an open invite is one row with Accept and Decline, also when it was saved as a notification", () => {
    show({ gameInvites: { [key]: [invite] }, notifications: [saved(key)] });
    expect(rows()).toHaveLength(1);
    const row = within(rows()[0]);
    expect(rows()[0]).toHaveTextContent(`Ann invited you to play ${name}`);
    expect(rows()[0]).toHaveTextContent(`${name} Invite`);
    expect(row.getByTitle(`${name} Invite`)).toContainHTML(`<i class="fas ${icon}"></i>`);
    expect(screen.getByText("Unread (1)")).toBeInTheDocument();

    fireEvent.click(row.getByRole("button", { name: "Decline" }));
    expect(window[hooks.decline]).toHaveBeenCalledWith(invite);
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.click(row.getByRole("button", { name: "Accept" }));
    expect(window[hooks.accept]).toHaveBeenCalledTimes(1);
    expect(window[hooks.accept]).toHaveBeenCalledWith(invite);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  test("tapping the row accepts it", () => {
    show({ gameInvites: { [key]: [invite] } });
    fireEvent.click(screen.getByText("Ann"));
    expect(window[hooks.accept]).toHaveBeenCalledWith(invite);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  test("a saved invite alone can be answered too", () => {
    show({ notifications: [saved(key, { inviterName: "Ann" })] });
    expect(rows()[0]).toHaveTextContent(`Ann invited you to play ${name}`);
    fireEvent.click(within(rows()[0]).getByRole("button", { name: "Accept" }));
    expect(window[hooks.accept]).toHaveBeenCalledWith(expect.objectContaining({ gameId: "g1", from: "ann", name: "Ann" }));
  });

  test("an answered invite is gone", () => {
    markHandled("g1", "ann");
    show({ gameInvites: { [key]: [invite] }, notifications: [saved(key)] });
    expect(rows()).toHaveLength(0);
    expect(screen.getByText("No notifications yet")).toBeInTheDocument();
  });

  test("the saved notification's link and label", () => {
    expect(getNotificationLink(saved(key, { data: { gameId: "g 1" } }))).toBe(`${path}/g%201`);
    expect(getNotificationLink(saved(key, { data: {} }))).toBe(path);
    expect(getNotificationDisplayParts(saved(key)).typeMeta).toEqual({ label: `${name} Invite`, icon: `fas ${icon}`, color: "#0A465A" });
  });
});

test("the same game id in two games stays two invites, and other notifications stay", () => {
  const one = { gameId: "g1", from: "ann", name: "Ann", ts: Date.now() };
  show({
    gameInvites: { chess: [one], carrom: [one] },
    notifications: [{ _id: "p", type: "postReact", isSeen: true, timestamp: new Date().toISOString(), text: "Bob reacted" }],
  });
  expect(rows()).toHaveLength(3);
  ["Ann invited you to play Carrom", "Ann invited you to play Chess", "Bob reacted"].forEach((text) =>
    expect(rows().filter((row) => row.textContent.includes(text))).toHaveLength(1),
  );
});
