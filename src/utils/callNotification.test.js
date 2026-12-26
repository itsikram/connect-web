// The browser's "… is calling you" notification while a call rings in a tab.
import { closeCallNotification, showCallNotification } from "./callNotification";

jest.mock("../services/webNotificationService", () => ({
  __esModule: true,
  default: { hasActivePushSubscription: () => false },
}));

let shown;
let showDelay;
beforeEach(() => {
  shown = [];
  showDelay = 0;
  const registration = {
    showNotification: async (title, options) => {
      if (showDelay) await new Promise((r) => setTimeout(r, showDelay));
      const n = { title, ...options };
      n.close = () => {
        shown = shown.filter((other) => other !== n);
      };
      shown.push(n);
    },
    getNotifications: async () => [...shown],
  };
  global.Notification = { permission: "granted" };
  Object.defineProperty(navigator, "serviceWorker", {
    configurable: true,
    value: { ready: Promise.resolve(registration), addEventListener: () => {} },
  });
});
afterEach(async () => {
  jest.useRealTimers();
  await closeCallNotification();
});

const call = (channelName) => ({
  callerName: "Peer",
  callType: "audio",
  callData: { from: "peer", channelName },
});

it("shows the call and closes it", async () => {
  await showCallNotification(call("a"));
  expect(shown.map((n) => n.data.channelName)).toEqual(["a"]);
  await closeCallNotification();
  expect(shown).toEqual([]);
});

it("a call that ends while its notification is being shown leaves none behind", async () => {
  showDelay = 30;
  const showing = showCallNotification(call("a"));
  await new Promise((r) => setTimeout(r, 10));
  await closeCallNotification();
  await showing;
  expect(shown).toEqual([]);
});

it("the time limit of an earlier call does not close the next one's notification", async () => {
  jest.useFakeTimers();
  await showCallNotification(call("a"));
  jest.advanceTimersByTime(40 * 1000);
  await closeCallNotification();
  await showCallNotification(call("b"));
  jest.advanceTimersByTime(30 * 1000);
  await Promise.resolve();
  expect(shown.map((n) => n.data.channelName)).toEqual(["b"]);
});
