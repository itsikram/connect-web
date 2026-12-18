// The request guards for several signed-in accounts.
import api from "./api";
import { findAccount, rememberSession } from "../utils/accountVault";
import { setTabAccount } from "../utils/sessionGuard";
import { leavePage } from "../utils/pageNavigation";
import { getUserFromStorage, setUserInStorage } from "../utils/storageUtils";
import { makeSession, makeToken } from "../utils/accountTestSession";

jest.mock("axios", () => jest.requireActual("axios/dist/node/axios.cjs"));
jest.mock("../utils/pageNavigation", () => ({ leavePage: jest.fn() }));

const ann = makeSession("a", "Ann");
const bob = makeSession("b", "Bob");

let answers;
let sent;
const adapter = async (config) => {
  sent.push(config.headers.Authorization);
  const status = answers.shift() || 200;
  const response = { status, statusText: "", data: { ok: true }, headers: {}, config };
  if (status >= 400) {
    const error = new Error(String(status));
    throw Object.assign(error, { response, config, isAxiosError: true });
  }
  return response;
};
const post = () => api.post("/post/like", {}, { adapter });

const onLogout = jest.fn();
beforeEach(() => {
  localStorage.clear();
  jest.clearAllMocks();
  jest.spyOn(console, "warn").mockImplementation(() => {});
  answers = [];
  sent = [];
  rememberSession(ann);
  rememberSession(bob);
  setUserInStorage(ann);
  setTabAccount("user-a");
  window.addEventListener("auth:logout", onLogout);
});
afterEach(() => window.removeEventListener("auth:logout", onLogout));

it("sends with the account in use", async () => {
  await post();
  expect(sent).toEqual([ann.accessToken]);
});

it("sends nothing in another account's name after a switch in another tab", async () => {
  setUserInStorage(bob);
  const settled = jest.fn();
  post().then(settled, settled);
  await new Promise((resolve) => setTimeout(resolve, 20));
  expect(sent).toEqual([]);
  expect(settled).not.toHaveBeenCalled();
  expect(leavePage).toHaveBeenCalledWith("/");
});

it("a refused old token is tried again with the renewed one, without logging out", async () => {
  const renewed = makeToken("user-a", { mark: 2 });
  answers = [401];
  const request = post();
  await Promise.resolve();
  setUserInStorage({ ...ann, accessToken: renewed });
  await expect(request).resolves.toMatchObject({ status: 200 });
  expect(sent).toEqual([ann.accessToken, renewed]);
  expect(onLogout).not.toHaveBeenCalled();
});

it("a refused current token ends that session only", async () => {
  answers = [401];
  await expect(post()).rejects.toBeTruthy();
  expect(onLogout).toHaveBeenCalledTimes(1);
  expect(getUserFromStorage()).toBeFalsy();
  expect(findAccount("user-a").expired).toBe(true);
  expect(findAccount("user-b").expired).toBe(false);
});
