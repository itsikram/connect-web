// public/sw.js with several accounts signed in: whose notification is it, and
// what does tapping it open.
import fs from "fs";
import path from "path";

const source = fs.readFileSync(path.resolve(__dirname, "../../public/sw.js"), "utf8");
const ORIGIN = "https://connect.test";

const boot = ({ accounts, pages = [], shown = [] } = {}) => {
  const handlers = {};
  const store = new Map();
  class FakeResponse {
    constructor(body) { this.body = body; }
    async json() { return JSON.parse(this.body); }
  }
  if (accounts) store.set("/__accounts", new FakeResponse(JSON.stringify(accounts)));
  const caches = {
    open: async () => ({
      match: async (key) => store.get(key),
      put: async (key, value) => { store.set(key, value); },
    }),
  };
  const showNotification = jest.fn(async () => {});
  const clients = { matchAll: async () => pages, openWindow: jest.fn(async () => {}) };
  const self = {
    addEventListener: (type, fn) => { handlers[type] = fn; },
    location: { origin: ORIGIN, hostname: "connect.test" },
    navigator: { userAgent: "Chrome" },
    crypto: { randomUUID: () => "ticket-1" },
    registration: { showNotification, getNotifications: async () => shown },
  };
  class FakeChannel {
    constructor() {
      this.port1 = {};
      this.port2 = { postMessage: (data) => this.port1.onmessage({ data }) };
    }
  }
  const instantly = (fn, ms) => setTimeout(fn, Math.min(ms, 20));
  // eslint-disable-next-line no-new-func
  new Function("self", "caches", "clients", "Response", "MessageChannel", "setTimeout", "console", source)(
    self, caches, clients, FakeResponse, FakeChannel, instantly, { log() {}, warn() {}, error() {} },
  );
  const fire = async (type, event) => {
    let done;
    handlers[type]({ ...event, waitUntil: (promise) => { done = promise; } });
    await done;
  };
  return {
    showNotification,
    clients,
    store,
    push: (payload) => fire("push", { data: { json: () => payload } }),
    click: (data, action = "") => fire("notificationclick", { action, notification: { data, close() {} } }),
  };
};

const page = (answers = true) => ({
  url: `${ORIGIN}/`,
  visibilityState: "visible",
  focus: jest.fn(async () => {}),
  navigate: jest.fn(async () => {}),
  postMessage: jest.fn((message, ports) => answers && ports?.[0]?.postMessage(true)),
});
const accounts = { active: "ann", names: { ann: "Ann", bob: "Bob" } };
const message = (accountId) => ({ title: "Cat", body: "Hi", tag: "chat-cat", data: { type: "message", accountId, url: "/message/cat" } });
const call = (accountId) => ({
  title: "Cat is calling",
  data: { type: "incoming_call", accountId, callerId: "cat", channelName: "room", isAudio: "true" },
});

it("a message for the account in use stays quiet while its page is open", async () => {
  const sw = boot({ accounts, pages: [page()] });
  await sw.push(message("ann"));
  expect(sw.showNotification).not.toHaveBeenCalled();
});

it("a message for another account always shows, and says for whom", async () => {
  const sw = boot({ accounts, pages: [page()] });
  await sw.push(message("bob"));
  expect(sw.showNotification).toHaveBeenCalledWith("Cat (for Bob)", expect.objectContaining({ tag: "chat-cat:bob" }));
});

it("without account details everything is as before", async () => {
  for (const options of [{}, { accounts }]) {
    const sw = boot(options);
    // eslint-disable-next-line no-await-in-loop
    await sw.push(message(options.accounts ? "unknown" : "bob"));
    expect(sw.showNotification).toHaveBeenCalledWith("Cat", expect.objectContaining({ tag: "chat-cat" }));
  }
});

it("a call for another account does not ring on this account's page", async () => {
  const open = page();
  const sw = boot({ accounts, pages: [open] });
  await sw.push(call("bob"));
  expect(open.postMessage).not.toHaveBeenCalled();
  expect(open.focus).not.toHaveBeenCalled();
  const [title, options] = sw.showNotification.mock.calls[0];
  expect(title).toBe("Cat is calling (for Bob)");
  expect(options.actions).toEqual([{ action: "accept_call", title: "Switch and accept" }]);

  await sw.push(call("ann"));
  expect(open.postMessage).toHaveBeenCalledWith(expect.objectContaining({ type: "INCOMING_CALL_PUSH" }));
  expect(sw.showNotification.mock.calls[1][1].actions).toHaveLength(2);
});

it("tapping asks the open page to switch, with a one-time ticket", async () => {
  const open = page();
  const sw = boot({ accounts, pages: [open] });
  await sw.click(message("bob").data);
  expect(open.postMessage.mock.calls[0][0]).toEqual({
    type: "OPEN_FOR_ACCOUNT",
    url: `${ORIGIN}/message/cat?account_ticket=ticket-1`,
  });
  expect(open.navigate).not.toHaveBeenCalled();
  await expect(sw.store.get("/__account-ticket").json()).resolves.toMatchObject({ ticket: "ticket-1", accountId: "bob" });
});

it("moves a page that does not answer, or opens a new one", async () => {
  const silent = page(false);
  let sw = boot({ accounts, pages: [silent] });
  await sw.click(call("bob").data, "accept_call");
  const url = new URL(silent.navigate.mock.calls[0][0]);
  expect(url.pathname).toBe("/message/cat");
  expect(url.searchParams.get("call_action")).toBe("accept");
  expect(url.searchParams.get("account_ticket")).toBe("ticket-1");

  sw = boot({ accounts });
  await sw.click(message("bob").data);
  expect(sw.clients.openWindow).toHaveBeenCalledWith(`${ORIGIN}/message/cat?account_ticket=ticket-1`);
});

it("tapping a notification of the account in use needs no ticket", async () => {
  const open = page();
  const sw = boot({ accounts, pages: [open] });
  await sw.click(message("ann").data);
  expect(open.navigate).toHaveBeenCalledWith("/message/cat");
  expect(sw.store.has("/__account-ticket")).toBe(false);

  await sw.click(call("ann").data, "reject_call");
  expect(open.postMessage).toHaveBeenCalledWith(expect.objectContaining({ type: "INCOMING_CALL_ACTION", action: "reject" }));
});

describe("a call for the account in use", () => {
  const ringing = call("ann").data;

  it.each([["accept_call", "accept"], ["", undefined]])(
    "an open page takes it (%s) and is not loaded again",
    async (action, passedOn) => {
      const open = page();
      const sw = boot({ accounts, pages: [open] });
      await sw.click(ringing, action);
      expect(open.focus).toHaveBeenCalled();
      expect(open.postMessage.mock.calls[0][0].data).toEqual(ringing);
      expect(open.postMessage.mock.calls[0][0].action).toBe(passedOn);
      expect(open.navigate).not.toHaveBeenCalled();
      expect(sw.clients.openWindow).not.toHaveBeenCalled();
    },
  );

  it("a page that does not answer is sent to the call's address", async () => {
    const silent = page(false);
    const sw = boot({ accounts, pages: [silent] });
    await sw.click(ringing, "accept_call");
    const url = new URL(silent.navigate.mock.calls[0][0], ORIGIN);
    expect(url.searchParams.get("incoming_call")).toBe("1");
    expect(url.searchParams.get("call_action")).toBe("accept");
    expect(url.searchParams.get("channelName")).toBe("room");
    // Proves to the page that Accept was really pressed (incomingCallFromPush.js).
    expect(url.searchParams.get("call_ticket")).toBe("ticket-1");
    await expect(sw.store.get("/__call-ticket").json()).resolves.toMatchObject({ ticket: "ticket-1", channelName: "room" });
  });

  it("with no page open the app opens on the call", async () => {
    const sw = boot({ accounts });
    await sw.click(ringing, "accept_call");
    expect(sw.clients.openWindow.mock.calls[0][0]).toContain("call_action=accept");
  });

  it("its notification closes when the call is missed, and only its own", async () => {
    const mine = { data: ringing, close: jest.fn() };
    const other = { data: { ...ringing, channelName: "another room" }, close: jest.fn() };
    const sw = boot({ accounts, shown: [mine, other] });
    await sw.push({ title: "Missed audio call", data: { type: "missed_call", channelName: "room", accountId: "ann" } });
    expect(mine.close).toHaveBeenCalled();
    expect(other.close).not.toHaveBeenCalled();
    expect(sw.showNotification).toHaveBeenCalled();
  });
});

it.each(["https://evil.test/login", "//evil.test", "/\\evil.test", "javascript:alert(1)"])(
  "a notification never opens another site (%s)",
  async (url) => {
    const open = page();
    let sw = boot({ accounts, pages: [open] });
    await sw.click({ type: "message", accountId: "ann", url });
    expect(open.navigate).toHaveBeenCalledWith("/");
    sw = boot({ accounts });
    await sw.click({ type: "message", accountId: "bob", url });
    expect(sw.clients.openWindow).toHaveBeenCalledWith(`${ORIGIN}/?account_ticket=ticket-1`);
  },
);
