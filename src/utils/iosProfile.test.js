import fs from "fs";
import path from "path";
import { findIosProfile, openIosProfile } from "./iosProfile";
import { toast } from "react-toastify";
import { showErrorToast, showInfoToast } from "./toastUtils";

jest.mock("./offlineUtils", () => ({ getServerAddress: () => "https://api.test/" }));
jest.mock("react-toastify", () => ({ toast: { dismiss: jest.fn() } }));
jest.mock("./toastUtils", () => ({ showErrorToast: jest.fn(), showInfoToast: jest.fn() }));

const SITE = `${window.location.origin}/connect.mobileconfig`;
const API = "https://api.test/api/connect/ios-profile";
const PROFILE = fs.readFileSync(path.resolve(__dirname, "../../public/connect.mobileconfig"), "utf8");

const answer = (body, { status = 200, type = "application/x-apple-aspen-config" } = {}) => ({
  ok: status < 400,
  headers: { get: () => type },
  text: async () => body,
});
const good = () => answer(PROFILE);
const down = () => answer('{"error":"Database unavailable"}', { status: 503, type: "application/json" });
const appPage = () => answer("<!doctype html>", { type: "text/html" });
const cutOff = () => answer(PROFILE.slice(0, 20000));
const offline = () => { throw new TypeError("Load failed"); };

// Each address gives its answers in order, then keeps giving the last one.
const serve = (answers) => {
  global.fetch = jest.fn(async (url) => (answers[url].length > 1 ? answers[url].shift() : answers[url][0])());
};

const userAgent = (value) => Object.defineProperty(window.navigator, "userAgent", { value, configurable: true });
const SAFARI = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 Version/18.5 Mobile/15E148 Safari/604.1";

const realTimeout = global.setTimeout;
beforeEach(() => {
  jest.clearAllMocks();
  userAgent(SAFARI);
  jest.spyOn(global, "setTimeout").mockImplementation((fn, ms) => realTimeout(fn, ms / 1000));
});
afterEach(() => jest.restoreAllMocks());

test("the website's own copy is used when it is fine", async () => {
  serve({ [SITE]: [good], [API]: [good] });
  expect(await findIosProfile()).toBe(SITE);
  expect(global.fetch).toHaveBeenCalledTimes(1);
});

test.each([["an error", down], ["the app page", appPage], ["half a file", cutOff], ["nothing", offline]])(
  "the server's copy is used when the website gives %s",
  async (_name, broken) => {
    serve({ [SITE]: [broken], [API]: [good] });
    expect(await findIosProfile()).toBe(API);
  },
);

test("it tries again after a short outage", async () => {
  serve({ [SITE]: [offline, good], [API]: [down] });
  expect(await findIosProfile()).toBe(SITE);
});

test("a download that hangs is given up on, and the next address is tried", async () => {
  global.fetch = jest.fn((url, { signal }) =>
    url === API
      ? Promise.resolve(good())
      : new Promise((_, reject) => signal.addEventListener("abort", () => reject(new Error("aborted")))));
  expect(await findIosProfile()).toBe(API);
});

test("Safari never opens a broken address: a message is shown instead", async () => {
  serve({ [SITE]: [offline], [API]: [down] });
  const open = jest.fn();
  await openIosProfile(null, open);
  expect(open).not.toHaveBeenCalled();
  expect(showErrorToast).toHaveBeenCalledWith(expect.stringMatching(/try again/), expect.anything());
  // The progress message stays up during the retries and is then taken away
  const [, { autoClose, toastId }] = showInfoToast.mock.calls[0];
  expect(autoClose).toBe(false);
  expect(toast.dismiss).toHaveBeenCalledWith(toastId);

  serve({ [SITE]: [good] });
  await openIosProfile(null, open);
  expect(open).toHaveBeenCalledWith(SITE);
});

test("two quick taps open it once", async () => {
  serve({ [SITE]: [good], [API]: [good] });
  const open = jest.fn();
  await Promise.all([openIosProfile(null, open), openIosProfile(null, open)]);
  expect(open).toHaveBeenCalledTimes(1);
});

test("inside Facebook's browser it says to use Safari", async () => {
  userAgent("Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 [FBAN/FBIOS;FBAV/500.0]");
  serve({ [SITE]: [good] });
  const open = jest.fn();
  await openIosProfile(null, open);
  expect(open).not.toHaveBeenCalled();
  expect(showErrorToast).toHaveBeenCalledWith(expect.stringMatching(/Safari/), expect.anything());
});

test("the service worker leaves the profile to the browser", () => {
  const source = fs.readFileSync(path.resolve(__dirname, "../../public/sw.js"), "utf8");
  const handlers = {};
  const self = {
    addEventListener: (type, fn) => { handlers[type] = fn; },
    location: { origin: "https://connect.test", hostname: "connect.test" },
  };
  const quiet = { log() {}, warn() {}, error() {} };
  const never = () => new Promise(() => {});
  // eslint-disable-next-line no-new-func
  new Function("self", "caches", "fetch", "console", source)(self, { open: never, match: never }, never, quiet);
  const handled = (url, mode) => {
    const respondWith = jest.fn();
    handlers.fetch({
      request: { url: `https://connect.test${url}`, method: "GET", mode, headers: new Map() },
      respondWith,
      waitUntil() {},
    });
    return respondWith.mock.calls.length > 0;
  };
  expect(handled("/connect.mobileconfig", "navigate")).toBe(false);
  expect(handled("/connect.mobileconfig", "cors")).toBe(false);
  expect(handled("/download-app", "navigate")).toBe(true);
});
