// The agent opens the games and invites people to them.
jest.mock("../../../api/api", () => ({
  __esModule: true,
  default: { get: jest.fn(), post: jest.fn(), put: jest.fn(), delete: jest.fn() },
  invalidateGetCache: jest.fn(),
}));
jest.mock("../../../common/socket", () => ({
  __esModule: true,
  default: { emit: jest.fn(), on: jest.fn(), off: jest.fn() },
}));
jest.mock("../../../store", () => ({
  __esModule: true,
  default: { getState: () => ({}), dispatch: jest.fn() },
}));

const socket = require("../../../common/socket").default;
const { executeAction, getActionMeta } = require("./agentActions");
const { nativeActionToWebIntent } = require("./nativeAgentActions");
const { normalizeAgentAction, resolveCatalogRoute } = require("./agentCatalog");

const myProfile = { _id: "me", fullName: "Me", profilePic: "me.webp", coverPic: "cover.webp" };
const rahim = { _id: "rahim", fullName: "Rahim" };
const host = { name: "Me", avatar: "me.webp", cover: "cover.webp" };

const run = async (action, connect) => {
  const navigate = jest.fn();
  const result = await executeAction({ action, connect, myProfile, navigate, onClose: jest.fn() });
  return { result, to: navigate.mock.calls[0]?.[0] };
};

beforeEach(() => socket.emit.mockReset());

test.each([
  ["INVITE_CHESS", "chess:create", { color: "w" }, "/chess-game/g%201", "♟️ Chess started and invitation sent to Rahim."],
  ["INVITE_CARROM", "carrom:create", { variant: "classic", color: "w" }, "/carrom-game/g%201", "🎯 Carrom started and invitation sent to Rahim."],
])("%s makes a game for two on the server and opens it", async (action, event, options, path, message) => {
  socket.emit.mockImplementation((_event, _payload, ack) => ack({ ok: true, gameId: "g 1" }));
  const { result, to } = await run(action, rahim);
  expect(socket.emit).toHaveBeenCalledTimes(1);
  expect(socket.emit.mock.calls[0].slice(0, 2)).toEqual([
    event,
    { opponent: { kind: "invite", profileId: "rahim" }, ...options, host },
  ]);
  expect(to).toBe(path);
  expect(result).toMatchObject({ success: true, message });
});

test("a refused carrom game is said, and nothing opens", async () => {
  socket.emit.mockImplementation((_event, _payload, ack) => ack({ ok: false, message: "They blocked you." }));
  const { result, to } = await run("INVITE_CARROM", rahim);
  expect(result).toEqual({ success: false, message: "Couldn't start Carrom: They blocked you." });
  expect(to).toBeUndefined();
});

test("carrom without a person opens its menu", async () => {
  expect((await run("CREATE_CARROM")).to).toBe("/carrom-game");
  expect((await run("CREATE_CHESS")).to).toBe("/chess-game");
  expect(socket.emit).not.toHaveBeenCalled();
});

test("the names a model may use for carrom", () => {
  ["start_carrom", "OPEN_CARROM", "play carrom"].forEach((action) =>
    expect(nativeActionToWebIntent({ action, parameters: {} })).toMatchObject({ action: "CREATE_CARROM" }),
  );
  expect(nativeActionToWebIntent({ action: "INVITE_CARROM", parameters: { userName: "Rahim" } })).toMatchObject({
    action: "INVITE_CARROM",
    targetName: "Rahim",
  });
  expect(nativeActionToWebIntent({ action: "NAVIGATE", parameters: { route: "carrom" } })).toMatchObject({
    action: "NAVIGATE",
    targetRoute: "/carrom-game",
  });
  expect(normalizeAgentAction("play carrom")).toBe("CREATE_CARROM");
  expect(resolveCatalogRoute("the carrom page")).toMatchObject({ route: "/carrom-game" });
  expect(getActionMeta("INVITE_CARROM")).toMatchObject({ label: "Invite to Carrom", icon: "fa-carrom" });
});
