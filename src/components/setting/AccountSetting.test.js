// Settings → Account → This device: the browser's lock can be turned off as a
// whole, and "Lock Connect" depends on it.
import React from "react";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import AccountSetting from "./AccountSetting";
import { getAppLockEnabled, getDeviceLockEnabled, setAppLockEnabled } from "../../utils/deviceUnlock";
import { showErrorToast, showSuccessToast } from "../../utils/toastUtils";

jest.mock("react-redux", () => ({
  useDispatch: () => jest.fn(),
  useSelector: (pick) => pick({ profile: { _id: "p1", user: { email: "ann@example.com" } } }),
}));
jest.mock("../../api/api", () => ({
  __esModule: true,
  default: { get: jest.fn(() => new Promise(() => {})), post: jest.fn() },
  invalidateGetCache: jest.fn(),
}));
jest.mock("../../utils/toastUtils", () => ({ showSuccessToast: jest.fn(), showErrorToast: jest.fn() }));
jest.mock("../../services/actions/profileActions", () => ({ getProfileSuccess: (x) => x }));
jest.mock("../face/FaceCapture", () => () => null);
jest.mock("./AccountsCard", () => () => null); // has its own test
jest.mock("../../utils/storageUtils", () => ({ getUserFromStorage: jest.fn(), setUserInStorage: jest.fn() }));
jest.mock("../../contexts/AuthContext", () => ({
  AuthContext: require("react").createContext({ user: {}, updateUser: () => {}, logout: () => {} }),
}));

const verified = new Uint8Array(37);
verified[32] = 0x05;
const credentials = { create: jest.fn(), get: jest.fn() };

beforeEach(() => {
  jest.clearAllMocks();
  window.localStorage.clear();
  window.localStorage.setItem("connect.deviceUnlock.credentialId", "AQID");
  Object.defineProperty(window, "isSecureContext", { value: true, configurable: true });
  Object.defineProperty(navigator, "credentials", { value: credentials, configurable: true });
  if (!window.crypto?.getRandomValues) {
    Object.defineProperty(window, "crypto", { value: { getRandomValues: (a) => a }, configurable: true });
  }
  window.PublicKeyCredential = { isUserVerifyingPlatformAuthenticatorAvailable: async () => true };
  credentials.get.mockReset().mockResolvedValue({ response: { authenticatorData: verified.buffer } });
});

const open = async () => {
  await act(async () => { render(<AccountSetting />); });
  return {
    device: await screen.findByRole("switch", { name: /Use this device's lock/ }),
    app: screen.getByRole("switch", { name: /Lock Connect/ }),
  };
};

it("turns the lock off after one last unlock, and Lock Connect with it", async () => {
  act(() => setAppLockEnabled(true));
  const { device, app } = await open();
  expect(device).toBeChecked();
  expect(app).toBeChecked();

  fireEvent.click(device);
  await waitFor(() => expect(device).not.toBeChecked());
  expect(credentials.get).toHaveBeenCalledTimes(1);
  expect(getDeviceLockEnabled()).toBe(false);
  expect(getAppLockEnabled()).toBe(false);
  expect(app).not.toBeChecked();
  expect(app).toBeDisabled();

  fireEvent.click(device);
  await waitFor(() => expect(device).toBeChecked());
  expect(credentials.get).toHaveBeenCalledTimes(2);
  expect(app).toBeEnabled();
  expect(showSuccessToast).toHaveBeenCalledTimes(2);
});

it("stays on when the browser's window is closed", async () => {
  const { device } = await open();
  credentials.get.mockRejectedValue(Object.assign(new Error("no"), { name: "NotAllowedError" }));
  fireEvent.click(device);
  await waitFor(() => expect(device).toBeEnabled());
  expect(device).toBeChecked();
  expect(getDeviceLockEnabled()).toBe(true);
  expect(showErrorToast).not.toHaveBeenCalled();
});
