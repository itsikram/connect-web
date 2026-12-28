import { act, renderHook } from "@testing-library/react";
import useGameInvites from "./useGameInvites";
import socket from "../common/socket";
import api from "../api/api";
import * as toasts from "../utils/toastUtils";
import { isCarromInviteHandled } from "../utils/carromInviteUtils";

jest.mock("../common/socket", () => {
  const handlers = new Map();
  return {
    __esModule: true,
    default: {
      connected: true,
      handlers,
      emit: jest.fn(),
      on: (name, fn) => handlers.set(name, fn),
      off: (name) => handlers.delete(name),
    },
  };
});
jest.mock("../api/api", () => ({ __esModule: true, default: { post: jest.fn() } }));
jest.mock("../utils/toastUtils", () => ({
  __esModule: true,
  showLudoInviteToast: jest.fn(),
  showChessInviteToast: jest.fn(),
  showCarromInviteToast: jest.fn(),
  PARLOR_TOASTS: { police: jest.fn(), callbreak: jest.fn(), pool: jest.fn() },
  dismissToast: jest.fn(),
}));

// key, name, path, its toast, and what Accept hands to the game's page
const GAMES = [
  ["ludo", "Ludo", "/ludo-game", "showLudoInviteToast", { slotIndex: 2 }],
  ["chess", "Chess", "/chess-game", "showChessInviteToast", true],
  ["carrom", "Carrom", "/carrom-game", "showCarromInviteToast", true],
  ["police", "Chor Police", "/chor-police-game", "police", true],
  ["callbreak", "Call Break", "/call-break-game", "callbreak", true],
  ["pool", "8 Ball Pool", "/pool-game", "pool", true],
];

// The table games keep their toasts together, by game.
const toastOf = (name) => toasts[name] || toasts.PARLOR_TOASTS[name];

const invite = (extra) => ({ gameId: "g1", by: "ann", name: "Ann", avatar: "ann.webp", to: "me", slotIndex: 2, ts: 5, ...extra });
const send = (event, payload) => act(async () => socket.handlers.get(event)(payload));

const navigate = jest.fn();
const open = () =>
  renderHook((props) => useGameInvites({ profileId: "me", myId: "me", isAuthenticated: true, navigate, ...props }));

beforeEach(() => {
  socket.handlers.clear();
  sessionStorage.clear();
  localStorage.clear();
  window.history.pushState({}, "", "/");
  api.post.mockResolvedValue({ status: 200 });
  GAMES.forEach(([, , , toast]) => toastOf(toast).mockReturnValue(`${toast}-id`));
});

describe.each(GAMES)("%s", (key, name, path, toast, acceptInvite) => {
  test("asks for the open invites and lists them", async () => {
    const { result } = open();
    expect(socket.emit).toHaveBeenCalledWith(`${key}:invites:get`, {});
    await send(`${key}:invites`, { invites: [invite(), invite({ gameId: "g2" }), { by: "no game" }] });
    expect(result.current[key].map((item) => item.gameId)).toEqual(["g1", "g2"]);
    expect(result.current[key][0]).toMatchObject({ from: "ann", name: "Ann", avatar: "ann.webp", reinvite: false });
    GAMES.filter(([other]) => other !== key).forEach(([other]) => expect(result.current[other]).toEqual([]));
  });

  test("a new invite shows one toast; Accept opens the game", async () => {
    const { result } = open();
    await send(`${key}:invite`, invite());
    await send(`${key}:invite`, invite());
    expect(toastOf(toast)).toHaveBeenCalledTimes(1);
    expect(toastOf(toast).mock.calls[0].slice(0, 2)).toEqual(["Ann", "ann.webp"]);
    expect(result.current[key]).toHaveLength(1);

    await act(async () => toastOf(toast).mock.calls[0][2]());
    expect(navigate).toHaveBeenCalledWith(`${path}/g1`, { state: { acceptInvite } });
    expect(toasts.dismissToast).toHaveBeenCalledWith(`${toast}-id`);
    expect(api.post).toHaveBeenCalledWith(`/notification/resolve-${key}-invite`, { gameId: "g1", inviterId: "ann" });
    expect(result.current[key]).toEqual([]);

    // Answered: the same invite is not announced again, a new request for the same game is.
    await send(`${key}:invites`, { invites: [invite({ inviteId: "again" })] });
    expect(toastOf(toast)).toHaveBeenCalledTimes(1);
    await send(`${key}:invite`, invite({ inviteId: "re", reinvite: true }));
    expect(toastOf(toast)).toHaveBeenCalledTimes(2);
  });

  test("the notification menu answers through the window", async () => {
    const { result, unmount } = open();
    await send(`${key}:invite`, invite());
    await act(async () => window[`decline${name}InviteFromHeader`](result.current[key][0]));
    expect(socket.emit).toHaveBeenCalledWith(`${key}:invites:dismiss`, { gameId: "g1", by: "ann" });
    expect(navigate).not.toHaveBeenCalled();
    expect(result.current[key]).toEqual([]);

    await act(async () => window[`accept${name}InviteFromHeader`](invite({ gameId: "g 9", from: "bob" })));
    expect(navigate).toHaveBeenCalledWith(`${path}/g%209`, { state: { acceptInvite } });

    unmount();
    expect(window[`accept${name}InviteFromHeader`]).toBeUndefined();
    expect(window[`decline${name}InviteFromHeader`]).toBeUndefined();
    expect(socket.handlers.size).toBe(0);
  });

  test("no toast on the game's own page or for someone else, and a withdrawn invite takes its toast away", async () => {
    open();
    window.history.pushState({}, "", `${path}/other`);
    await send(`${key}:invite`, invite());
    window.history.pushState({}, "", "/");
    await send(`${key}:invite`, invite({ gameId: "g3", to: "bob" }));
    expect(toastOf(toast)).not.toHaveBeenCalled();
    await send(`${key}:invite`, invite({ gameId: "g4" }));
    expect(toastOf(toast)).toHaveBeenCalledTimes(1);
    await send(`${key}:invites`, { invites: [] });
    expect(toasts.dismissToast).toHaveBeenCalledWith(`${toast}-id`);
  });
});

test("signed out: nothing is asked or listened to", () => {
  renderHook(() => useGameInvites({ profileId: "", myId: undefined, isAuthenticated: false, navigate }));
  expect(socket.handlers.size).toBe(0);
  expect(socket.emit).not.toHaveBeenCalled();
});

test("an answered carrom invite is remembered under carrom's own name", async () => {
  open();
  await act(async () => window.declineCarromInviteFromHeader(invite({ from: "ann" })));
  expect(isCarromInviteHandled("g1", "ann")).toBe(true);
  expect(JSON.parse(sessionStorage.getItem("carrom_handled_invites"))).toEqual(["g1:ann"]);
  expect(sessionStorage.getItem("chess_handled_invites")).toBeNull();
});
