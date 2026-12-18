import { makeSession } from "./accountTestSession";

const ann = makeSession("a", "Ann");
const bob = makeSession("b", "Bob");

let store;
let vault;
let boot;
let notice;
let worker;

const load = () => {
  jest.resetModules();
  /* eslint-disable global-require */
  vault = require("./accountVault");
  boot = require("./accountBoot");
  notice = require("./accountNotice");
  worker = require("./accountWorker");
  /* eslint-enable global-require */
};

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  store = new Map();
  global.Response = class {
    constructor(body) { this.body = body; }
    async json() { return JSON.parse(this.body); }
  };
  global.caches = {
    open: async () => ({
      match: async (key) => store.get(key),
      put: async (key, value) => { store.set(key, value); },
      delete: async (key) => store.delete(key),
    }),
  };
  load();
  vault.rememberSession(ann);
  vault.rememberSession(bob);
  localStorage.setItem("user", JSON.stringify(ann));
});

afterEach(() => {
  delete global.caches;
  window.history.replaceState(null, "", "/");
});

const leaveTicket = (patch = {}) =>
  store.set("/__account-ticket", new Response(JSON.stringify({ ticket: "t1", accountId: "profile-b", at: Date.now(), ...patch })));

it("opens the notification's account and drops the ticket from the address", async () => {
  leaveTicket();
  window.history.replaceState(null, "", "/message/9?x=1&account_ticket=t1");
  await boot.prepareAccount();
  expect(vault.activeUserId()).toBe("user-b");
  expect(window.location.pathname + window.location.search).toBe("/message/9?x=1");
  expect(store.has("/__account-ticket")).toBe(false);
  expect(notice.takeSwitchNotice()).toBe("Bob Test");
});

it("a link with a made-up, used or old ticket changes nothing", async () => {
  window.history.replaceState(null, "", "/?account_ticket=t1");
  await boot.prepareAccount();
  expect(vault.activeUserId()).toBe("user-a");

  leaveTicket();
  window.history.replaceState(null, "", "/?account_ticket=guess");
  await boot.prepareAccount();
  expect(vault.activeUserId()).toBe("user-a");

  leaveTicket({ at: Date.now() - 6 * 60 * 1000 });
  window.history.replaceState(null, "", "/?account_ticket=t1");
  await boot.prepareAccount();
  expect(vault.activeUserId()).toBe("user-a");
  expect(window.location.search).toBe("");
});

it("starts without waiting when there is no ticket", () => {
  expect(boot.prepareAccount()?.then).toBeUndefined();
});

it("gives the service worker names, never tokens", async () => {
  await worker.publishAccounts();
  const { body } = store.get("/__accounts");
  expect(JSON.parse(body)).toEqual({
    active: "profile-a",
    names: { "profile-a": "Ann Test", "profile-b": "Bob Test" },
  });
  expect(body).not.toContain(ann.accessToken);
});
