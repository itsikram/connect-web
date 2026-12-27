// Several accounts signed in: adding, switching, logging out of one or all.
import React, { useContext } from "react";
import { act, render, waitFor } from "@testing-library/react";
import axios from "axios";
import { AuthContext, AuthProvider } from "./AuthContext";
import { leavePage } from "../utils/pageNavigation";
import { isCallBusy } from "../utils/callSession";
import { activeUserId, findAccount, readAccounts, rememberSession } from "../utils/accountVault";
import { setTabAccount } from "../utils/sessionGuard";
import { makeSession, makeToken } from "../utils/accountTestSession";
import { setUserInStorage } from "../utils/storageUtils";

const mockDispatch = jest.fn();
const mockSocket = { connected: true, disconnect: jest.fn() };
const mockPush = { cleanup: jest.fn(), getBrowserId: jest.fn() };
jest.mock("axios", () => {
  const request = jest.fn();
  request.post = jest.fn();
  return { __esModule: true, default: request };
});
jest.mock("react-redux", () => ({ useDispatch: () => mockDispatch }));
jest.mock("react-router-dom", () => ({ useNavigate: () => jest.fn() }), { virtual: true });
jest.mock("../utils/pageNavigation", () => ({ leavePage: jest.fn() }));
jest.mock("../utils/callSession", () => ({ isCallBusy: jest.fn(() => false) }));
jest.mock("../common/socket", () => ({ __esModule: true, get default() { return mockSocket; } }));
jest.mock("../api/api", () => ({ __esModule: true, default: {} }));
jest.mock("../services/webNotificationService", () => ({ __esModule: true, get default() { return mockPush; } }));

const ann = makeSession("a", "Ann");
const bob = makeSession("b", "Bob");
const cat = makeSession("c", "Cat");

let auth;
const Probe = () => {
  auth = useContext(AuthContext);
  return null;
};
const start = async () => {
  await act(async () => {
    render(<AuthProvider><Probe /></AuthProvider>);
  });
};

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  setTabAccount("");
  jest.clearAllMocks();
  jest.spyOn(console, "log").mockImplementation(() => {});
  leavePage.mockImplementation(() => new Promise(() => {}));
  isCallBusy.mockReturnValue(false);
  mockPush.cleanup.mockResolvedValue();
  mockPush.getBrowserId.mockReturnValue("browser-1");
  axios.mockResolvedValue({ data: {} });
});

const signInBoth = () => {
  rememberSession(bob, { now: 1 });
  rememberSession(ann, { now: 2 });
  setUserInStorage(ann);
};

it("a session from before account switching gets into the list", async () => {
  setUserInStorage(ann);
  await start();
  expect(auth.isAuthenticated).toBe(true);
  expect(readAccounts().map((a) => a.userId)).toEqual(["user-a"]);
});

it("signing in to a second account keeps the first and opens the new one", async () => {
  setUserInStorage(ann);
  await start();
  axios.post.mockResolvedValue({ status: 202, data: bob });
  act(() => { auth.login({ email: "bob", password: "x" }); });
  await waitFor(() => expect(leavePage).toHaveBeenCalledWith("/"));
  expect(activeUserId()).toBe("user-b");
  expect(readAccounts().map((a) => a.userId)).toEqual(["user-a", "user-b"]);
  expect(auth.switchingTo.userId).toBe("user-b");
  // This page still belongs to Ann: nothing on it turns into Bob.
  expect(auth.user.user_id).toBe("user-a");
  expect(mockSocket.disconnect).toHaveBeenCalled();
});

it("signing in where Tag Manager runs opens the app on a fresh page without it", async () => {
  window.__tagManagerOn = true;
  try {
    await start();
    axios.post.mockResolvedValue({ status: 202, data: ann });
    act(() => { auth.login({ email: "ann", password: "x" }); });
    await waitFor(() => expect(leavePage).toHaveBeenCalledWith("/"));
    expect(activeUserId()).toBe("user-a");
    expect(auth.isAuthenticated).toBe(false);
  } finally {
    delete window.__tagManagerOn;
  }
});

it("signing in without Tag Manager stays on the page", async () => {
  await start();
  axios.post.mockResolvedValue({ status: 202, data: ann });
  await act(async () => { await auth.login({ email: "ann", password: "x" }); });
  expect(leavePage).not.toHaveBeenCalled();
  expect(auth.isAuthenticated).toBe(true);
});

it("refuses a sixth account without touching the one in use", async () => {
  ["1", "2", "3", "4"].forEach((id) => rememberSession(makeSession(id, id)));
  rememberSession(ann);
  setUserInStorage(ann);
  await start();
  axios.post.mockResolvedValue({ status: 202, data: bob });
  let result;
  await act(async () => { result = await auth.login({}); });
  expect(result.success).toBe(false);
  expect(result.error).toMatch(/5 accounts/);
  expect(activeUserId()).toBe("user-a");
  expect(findAccount("user-b")).toBeNull();
});

it("switches accounts, but not during a call or into an ended session", async () => {
  signInBoth();
  await start();
  isCallBusy.mockReturnValue(true);
  await expect(auth.switchAccount("user-b")).resolves.toMatchObject({ success: false, code: "call" });
  isCallBusy.mockReturnValue(false);
  await expect(auth.switchAccount("user-zzz")).resolves.toMatchObject({ success: false, code: "expired" });
  expect(activeUserId()).toBe("user-a");

  act(() => { auth.switchAccount("user-b"); });
  expect(activeUserId()).toBe("user-b");
  expect(leavePage).toHaveBeenCalledWith("/");
});

it("logging out of one account opens the other and keeps this browser's push address", async () => {
  signInBoth();
  await start();
  let result;
  await act(async () => { result = auth.logout(); });
  expect(result.switchedTo.userId).toBe("user-b");
  await waitFor(() => expect(leavePage).toHaveBeenCalledWith("/"));
  expect(activeUserId()).toBe("user-b");
  expect(readAccounts().map((a) => a.userId)).toEqual(["user-b"]);
  expect(mockPush.cleanup).not.toHaveBeenCalled();
  // Ann's notifications end with Ann's own token.
  const unregister = axios.mock.calls.find(([request]) => request.url.includes("unregister-browser"));
  expect(unregister[0].headers.Authorization).toBe(ann.accessToken);
  expect(unregister[0].data).toEqual({ profileId: "profile-a", browserId: "browser-1" });
});

it("logging out of the only account works as before", async () => {
  setUserInStorage(ann);
  await start();
  // What Ann looked at goes; her habits exist only here and stay.
  ["profile:cat", "profilePosts:cat", "chatList:profile-a", "connect.boot.v1:notifications", "habitsApp"].forEach((key) =>
    localStorage.setItem(key, "{}"));
  global.caches = { delete: jest.fn(async () => true) };
  let result;
  await act(async () => { result = auth.logout(); });
  expect(global.caches.delete).toHaveBeenCalledWith("connect-images-v1");
  delete global.caches;
  expect(Object.keys(localStorage).filter((key) => /cat|chatList|boot/.test(key))).toEqual([]);
  expect(localStorage.getItem("habitsApp")).toBe("{}");
  expect(result.switchedTo).toBeNull();
  expect(auth.isAuthenticated).toBe(false);
  expect(readAccounts()).toEqual([]);
  expect(activeUserId()).toBe("");
  expect(mockPush.cleanup).toHaveBeenCalledWith("profile-a", {}, { removePush: true, token: ann.accessToken });
  expect(leavePage).not.toHaveBeenCalled();
});

it("logging out of all accounts leaves none", async () => {
  signInBoth();
  await start();
  await act(async () => { auth.logout({ all: true }); });
  expect(auth.isAuthenticated).toBe(false);
  expect(readAccounts()).toEqual([]);
  expect(mockPush.cleanup).toHaveBeenCalled();
  const unregister = axios.mock.calls.map(([request]) => request.headers.Authorization);
  expect(unregister.every((token) => token === bob.accessToken)).toBe(true);
});

it("a session ended by the server does not open another account by itself", async () => {
  signInBoth();
  await start();
  await act(async () => { auth.logout({ expired: true }); });
  expect(auth.isAuthenticated).toBe(false);
  expect(activeUserId()).toBe("");
  expect(readAccounts()).toHaveLength(2);
  expect(leavePage).not.toHaveBeenCalled();
});

it("removes an account that is not in use, never the one in use", async () => {
  signInBoth();
  await start();
  expect(auth.removeAccount("user-a")).toBe(false);
  act(() => { expect(auth.removeAccount("user-b")).toBe(true); });
  expect(readAccounts().map((a) => a.userId)).toEqual(["user-a"]);
  expect(auth.isAuthenticated).toBe(true);
});

it("follows a switch or a log out made in another tab", async () => {
  signInBoth();
  await start();
  localStorage.setItem("user", JSON.stringify(bob));
  act(() => { window.dispatchEvent(new StorageEvent("storage", { key: "user" })); });
  expect(leavePage).toHaveBeenLastCalledWith("/");
  localStorage.removeItem("user");
  act(() => { window.dispatchEvent(new StorageEvent("storage", { key: "user" })); });
  expect(leavePage).toHaveBeenLastCalledWith("/login");
});

it("a changed password gives both the page and the list the new token", async () => {
  rememberSession(cat);
  setUserInStorage(cat);
  await start();
  const accessToken = makeToken("user-c", { mark: "new" });
  act(() => { auth.updateUser({ accessToken }); });
  expect(auth.getToken()).toBe(accessToken);
  expect(findAccount("user-c").session.accessToken).toBe(accessToken);
});
