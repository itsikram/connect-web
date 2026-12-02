// The agent must never place a second call on top of one in progress: the
// call screens silently ignore it, so the agent used to report a call that
// never started (and minimize itself).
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

const { executeAction } = require("./agentActions");
const { markCallActive, markCallIdle } = require("../../../utils/callSession");

const myProfile = { _id: "me", fullName: "Me" };
const rahim = { _id: "rahim", fullName: "Rahim" };

describe("agent call actions respect a call in progress", () => {
  let events;
  const onCallEvent = (event) => events.push(event.type);

  beforeEach(() => {
    events = [];
    window.addEventListener("startVideoCall", onCallEvent);
    window.addEventListener("startAudioCall", onCallEvent);
  });

  afterEach(() => {
    window.removeEventListener("startVideoCall", onCallEvent);
    window.removeEventListener("startAudioCall", onCallEvent);
    markCallIdle("audio");
    markCallIdle("video");
  });

  it.each(["VIDEO_CALL", "AUDIO_CALL"])("%s refuses while a call runs", async (action) => {
    markCallActive("audio", "existing-channel");
    const onClose = jest.fn();
    const result = await executeAction({
      action,
      connect: rahim,
      myProfile,
      navigate: jest.fn(),
      onClose,
    });
    expect(result.success).toBe(false);
    expect(result.message).toMatch(/already in an audio call/);
    expect(events).toEqual([]);
    expect(onClose).not.toHaveBeenCalled();
  });

  it("starts the call when no call is active", async () => {
    const onClose = jest.fn();
    const result = await executeAction({
      action: "VIDEO_CALL",
      connect: rahim,
      myProfile,
      navigate: jest.fn(),
      onClose,
    });
    expect(result.success).toBe(true);
    expect(events).toEqual(["startVideoCall"]);
    expect(onClose).toHaveBeenCalled();
  });
});
