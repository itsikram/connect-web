import { claimAccountData } from "./accountData";
import {
  MAX_ACCOUNTS,
  activateAccount,
  activeUserId,
  findAccount,
  findAccountByProfile,
  forgetAccount,
  hasRoomFor,
  markExpired,
  otherUsableAccounts,
  readAccounts,
  rememberSession,
  replaceToken,
  updateAccount,
} from "./accountVault";
import { isForeignSession, setTabAccount } from "./sessionGuard";
import { makeSession, makeToken } from "./accountTestSession";
import { getUserFromStorage, setUserInStorage } from "./storageUtils";

const ann = makeSession("a", "Ann");
const bob = makeSession("b", "Bob");

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  setTabAccount("");
});

const signInBoth = () => {
  rememberSession(ann, { now: 1 });
  rememberSession(bob, { now: 2 });
  setUserInStorage(bob);
};

describe("account vault", () => {
  it("keeps one entry per account and finds it by user or profile", () => {
    signInBoth();
    rememberSession({ ...ann, accessToken: makeToken("user-a", { mark: "again" }) });
    expect(readAccounts().map((a) => a.name)).toEqual(["Ann Test", "Bob Test"]);
    expect(findAccountByProfile("profile-a").userId).toBe("user-a");
    expect(activeUserId()).toBe("user-b");
    expect(otherUsableAccounts().map((a) => a.userId)).toEqual(["user-a"]);
  });

  it("survives damaged storage", () => {
    localStorage.setItem("connect.accounts.v1", "{oops");
    expect(readAccounts()).toEqual([]);
    localStorage.setItem("connect.accounts.v1", JSON.stringify({ accounts: [null, 3, { userId: "x" }] }));
    expect(readAccounts()).toEqual([]);
  });

  it("switching keeps the newest session of the account being left", () => {
    signInBoth();
    const newToken = makeToken("user-b", { mark: "after password change" });
    setUserInStorage({ ...bob, accessToken: newToken });
    expect(activateAccount("user-a")).toBe(true);
    expect(getUserFromStorage().accessToken).toBe(ann.accessToken);
    expect(findAccount("user-b").session.accessToken).toBe(newToken);
    expect(activateAccount("user-b")).toBe(true);
    expect(getUserFromStorage().accessToken).toBe(newToken);
  });

  it("does not bring back an account that was logged out", () => {
    signInBoth();
    forgetAccount("user-b");
    expect(activateAccount("user-a")).toBe(true);
    expect(readAccounts().map((a) => a.userId)).toEqual(["user-a"]);
  });

  it("never opens an account whose session ran out", () => {
    signInBoth();
    rememberSession({ ...ann, accessToken: makeToken("user-a", { expiresIn: -10 }) });
    expect(findAccount("user-a").expired).toBe(true);
    expect(activateAccount("user-a")).toBe(false);
    expect(activeUserId()).toBe("user-b");
    expect(markExpired(bob.accessToken)).toBe(true);
    expect(findAccount("user-b").expired).toBe(true);
    expect(otherUsableAccounts("")).toEqual([]);
  });

  it("holds five accounts; one that must sign in again gives up its place", () => {
    for (let i = 0; i < MAX_ACCOUNTS; i += 1) rememberSession(makeSession(`n${i}`, `N${i}`), { now: i });
    expect(hasRoomFor("user-new")).toBe(false);
    expect(hasRoomFor("user-n0")).toBe(true);
    expect(rememberSession(makeSession("new", "New"))).toBe(false);
    markExpired(findAccount("user-n2").session.accessToken);
    expect(hasRoomFor("user-new")).toBe(true);
    expect(rememberSession(makeSession("new", "New"))).toBe(true);
    expect(readAccounts()).toHaveLength(MAX_ACCOUNTS);
    expect(findAccount("user-n2")).toBeNull();
  });

  it("a renewed token replaces only the one it was made from", () => {
    signInBoth();
    replaceToken("user-b", bob.accessToken, "renewed");
    expect(getUserFromStorage().accessToken).toBe("renewed");
    expect(findAccount("user-b").session.accessToken).toBe("renewed");
    replaceToken("user-b", bob.accessToken, "late answer");
    expect(getUserFromStorage().accessToken).toBe("renewed");
    expect(findAccount("user-b").session.accessToken).toBe("renewed");
  });

  it("says nothing changed when nothing did", () => {
    signInBoth();
    const onChange = jest.fn();
    window.addEventListener("connect:accounts", onChange);
    updateAccount("user-a", { unread: 0 });
    expect(onChange).not.toHaveBeenCalled();
    updateAccount("user-a", { unread: 4 });
    expect(onChange).toHaveBeenCalledTimes(1);
    window.removeEventListener("connect:accounts", onChange);
  });
});

describe("data kept only in this browser", () => {
  it("follows its account", () => {
    localStorage.setItem("habitsApp", "ann's habits");
    localStorage.setItem("feedBoost:1", "ann");
    localStorage.setItem("theme", "dark");
    expect(claimAccountData("user-a")).toBe(false); // found here before: Ann's
    expect(localStorage.getItem("habitsApp")).toBe("ann's habits");

    expect(claimAccountData("user-b")).toBe(true);
    expect(localStorage.getItem("habitsApp")).toBeNull();
    expect(localStorage.getItem("feedBoost:1")).toBeNull();
    expect(localStorage.getItem("theme")).toBe("dark");
    localStorage.setItem("habitsApp", "bob's habits");

    claimAccountData("user-a");
    expect(localStorage.getItem("habitsApp")).toBe("ann's habits");
    expect(localStorage.getItem("feedBoost:1")).toBe("ann");
    claimAccountData("user-b");
    expect(localStorage.getItem("habitsApp")).toBe("bob's habits");
  });

  it("does nothing while nobody is signed in", () => {
    localStorage.setItem("habitsApp", "x");
    expect(claimAccountData("")).toBe(false);
    expect(localStorage.getItem("habitsApp")).toBe("x");
  });
});

describe("a tab left behind by a switch in another tab", () => {
  it("notices that the stored session is someone else's", () => {
    signInBoth();
    setTabAccount("user-b");
    expect(isForeignSession()).toBe(false);
    activateAccount("user-a");
    expect(isForeignSession()).toBe(true);
    localStorage.removeItem("user");
    expect(isForeignSession()).toBe(false);
  });
});
