import { act, fireEvent, render, screen } from "@testing-library/react";
import { AuthContext } from "../../contexts/AuthContext";
import { requireDeviceUnlock, isDeviceUnlockAvailable } from "../../utils/deviceUnlock";
import AppLock, { APP_LOCK_GRACE_MS } from "./AppLock";

jest.mock("../../contexts/AuthContext", () => ({
  AuthContext: require("react").createContext(null),
}));

let mockEnabled = false;
jest.mock("../../utils/deviceUnlock", () => ({
  getAppLockEnabled: () => mockEnabled,
  subscribeAppLock: () => () => {},
  isDeviceUnlockAvailable: jest.fn(() => Promise.resolve(true)),
  requireDeviceUnlock: jest.fn(() => Promise.resolve(true)),
}));

const mount = async (auth = { isAuthenticated: true, loading: false }) => {
  let utils;
  await act(async () => {
    utils = render(
      <AuthContext.Provider value={auth}>
        <AppLock />
      </AuthContext.Provider>,
    );
  });
  return utils;
};

const setVisibility = (state) => {
  Object.defineProperty(document, "visibilityState", { value: state, configurable: true });
  document.dispatchEvent(new Event("visibilitychange"));
};

beforeEach(() => {
  // react-scripts resets mock implementations before each test.
  isDeviceUnlockAvailable.mockImplementation(() => Promise.resolve(true));
  requireDeviceUnlock.mockImplementation(() => Promise.resolve(true));
});

afterEach(() => {
  jest.clearAllMocks();
  jest.restoreAllMocks();
  mockEnabled = false;
});

it("does nothing while app lock is off", async () => {
  await mount();
  expect(screen.queryByText("Connect is locked")).not.toBeInTheDocument();
});

it("covers the page on open and unlocks after the device check", async () => {
  mockEnabled = true;
  await mount();
  expect(screen.getByText("Connect is locked")).toBeInTheDocument();
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: "Unlock" }));
  });
  expect(requireDeviceUnlock).toHaveBeenCalled();
  expect(screen.queryByText("Connect is locked")).not.toBeInTheDocument();
});

it("stays locked when the device check fails", async () => {
  mockEnabled = true;
  requireDeviceUnlock.mockRejectedValueOnce({ code: "failed", message: "Your device didn't confirm it was you" });
  await mount();
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: "Unlock" }));
  });
  expect(screen.getByText("Your device didn't confirm it was you")).toBeInTheDocument();
  expect(screen.getByText("Connect is locked")).toBeInTheDocument();
});

it("doesn't lock a browser with no device lock", async () => {
  mockEnabled = true;
  isDeviceUnlockAvailable.mockResolvedValueOnce(false);
  await mount();
  expect(screen.queryByText("Connect is locked")).not.toBeInTheDocument();
});

it("locks again after the tab was hidden past the grace period, but not after a quick switch", async () => {
  mockEnabled = true;
  await mount();
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: "Unlock" }));
  });
  const now = jest.spyOn(Date, "now").mockReturnValue(1_000_000);
  act(() => setVisibility("hidden"));
  now.mockReturnValue(1_000_000 + 5_000);
  act(() => setVisibility("visible"));
  expect(screen.queryByText("Connect is locked")).not.toBeInTheDocument();

  act(() => setVisibility("hidden"));
  now.mockReturnValue(1_000_000 + APP_LOCK_GRACE_MS + 10_000);
  act(() => setVisibility("visible"));
  expect(screen.getByText("Connect is locked")).toBeInTheDocument();
});

it("keeps the page behind it out of reach, but not a call", async () => {
  mockEnabled = true;
  const outside = document.createElement("div");
  outside.innerHTML = '<input id="chat" /><div class="cs-root"><button id="answer">Accept</button></div>';
  document.body.appendChild(outside);
  await mount();
  const unlock = screen.getByRole("button", { name: "Unlock" });
  expect(document.documentElement).toHaveClass("app-locked");
  document.getElementById("chat").focus();
  expect(unlock).toHaveFocus();
  document.getElementById("answer").focus();
  expect(document.getElementById("answer")).toHaveFocus();

  await act(async () => {
    fireEvent.click(unlock);
  });
  expect(document.documentElement).not.toHaveClass("app-locked");
  document.getElementById("chat").focus();
  expect(document.getElementById("chat")).toHaveFocus();
  outside.remove();
});

it("doesn't lock someone who signs in during this visit", async () => {
  mockEnabled = true;
  const { rerender } = await mount({ isAuthenticated: false, loading: false });
  await act(async () => {
    rerender(
      <AuthContext.Provider value={{ isAuthenticated: true, loading: false }}>
        <AppLock />
      </AuthContext.Provider>,
    );
  });
  expect(screen.queryByText("Connect is locked")).not.toBeInTheDocument();
});
