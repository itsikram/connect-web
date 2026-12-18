import axios from "axios";
import {
  endAccountNotifications,
  refreshAccountSummaries,
  registerAccountsForPush,
  renewAccounts,
} from "./accountSessions";
import { findAccount, rememberSession, updateAccount } from "../utils/accountVault";
import { getUserFromStorage, setUserInStorage } from "../utils/storageUtils";
import { makeSession, makeToken } from "../utils/accountTestSession";

jest.mock("axios", () => ({ __esModule: true, default: jest.fn() }));

const ann = makeSession("a", "Ann");
const bob = makeSession("b", "Bob");
const NOW = Date.now();
const DAY_MS = 24 * 60 * 60 * 1000;

const subscription = {
  endpoint: "https://push.example/1",
  toJSON: () => ({ endpoint: "https://push.example/1", keys: { p256dh: "p", auth: "a" } }),
};

beforeEach(() => {
  localStorage.clear();
  axios.mockReset();
  rememberSession(ann);
  rememberSession(bob);
  setUserInStorage(ann);
  Object.defineProperty(navigator, "serviceWorker", {
    configurable: true,
    value: { getRegistration: async () => ({ pushManager: { getSubscription: async () => subscription } }) },
  });
});

const sent = () => axios.mock.calls.map(([request]) => request);

it("renews every account once a day with its own token", async () => {
  const renewed = { "user-a": makeToken("user-a", { mark: 2 }), "user-b": makeToken("user-b", { mark: 2 }) };
  axios.mockImplementation(async ({ headers }) => {
    const id = headers.Authorization === ann.accessToken ? "user-a" : "user-b";
    return { data: { accessToken: renewed[id], account: { name: `New ${id}`, profileId: id.replace("user", "profile"), unreadMessages: 2, unseenNotifications: 1 } } };
  });
  await renewAccounts({ now: NOW });
  expect(sent().map((request) => request.params)).toEqual([{ accountSync: 1 }, { accountSync: 1 }]);
  expect(getUserFromStorage().accessToken).toBe(renewed["user-a"]);
  expect(findAccount("user-b")).toMatchObject({ name: "New user-b", unread: 3, session: { accessToken: renewed["user-b"] } });

  axios.mockClear();
  await renewAccounts({ now: NOW + DAY_MS / 2 });
  expect(axios).not.toHaveBeenCalled();
  await renewAccounts({ now: NOW + DAY_MS + 1 });
  expect(axios).toHaveBeenCalledTimes(2);
});

it("keeps the old token when the server has no renewal yet, or is away", async () => {
  axios.mockRejectedValue({ response: { status: 404 } });
  await renewAccounts({ now: NOW });
  expect(findAccount("user-b").expired).toBe(false);
  expect(findAccount("user-b").renewedAt).toBeUndefined();
});

it("an account the server refuses must sign in again; the one in use is untouched", async () => {
  axios.mockRejectedValue({ response: { status: 401 } });
  await refreshAccountSummaries({ force: true, now: NOW });
  expect(sent()).toHaveLength(1);
  expect(sent()[0].headers.Authorization).toBe(bob.accessToken);
  expect(findAccount("user-b").expired).toBe(true);
  expect(findAccount("user-a").expired).toBe(false);
  expect(getUserFromStorage().accessToken).toBe(ann.accessToken);
});

it("gives the other accounts this browser's push address, again when it changes", async () => {
  axios.mockResolvedValue({ data: {} });
  await registerAccountsForPush("browser-1", { now: NOW });
  await registerAccountsForPush("browser-1", { now: NOW + 1000 });
  expect(sent()).toHaveLength(1);
  expect(sent()[0]).toMatchObject({
    url: expect.stringMatching(/\/api\/web-notification\/subscribe$/),
    headers: { Authorization: bob.accessToken },
    data: { profileId: "profile-b", browserId: "browser-1", subscription: { endpoint: subscription.endpoint, keys: { p256dh: "p", auth: "a" } } },
  });
  updateAccount("user-b", { pushEndpoint: "https://push.example/old" });
  await registerAccountsForPush("browser-1", { now: NOW + 2000 });
  expect(sent()).toHaveLength(2);
});

it("ends one account's notifications even if the server does not answer", async () => {
  axios.mockRejectedValue(new Error("offline"));
  await expect(endAccountNotifications(bob, "profile-b", "browser-1")).resolves.toBeUndefined();
  expect(sent().map((request) => request.url.split("/").pop())).toEqual(["unsubscribe", "unregister-browser"]);
});
