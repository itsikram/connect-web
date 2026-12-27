// Settings → Account → This device: the browser's lock can be turned off as a
// whole, and "Lock Connect" depends on it. Changing the email or deleting the
// account sends the current password along.
import React from "react";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import AccountSetting from "./AccountSetting";
import api from "../../api/api";
import { getAppLockEnabled, getDeviceLockEnabled, setAppLockEnabled } from "../../utils/deviceUnlock";
import { showErrorToast, showSuccessToast } from "../../utils/toastUtils";

jest.mock("react-redux", () => ({
  useDispatch: () => jest.fn(),
  useSelector: (pick) => pick({ profile: { _id: "p1", user: { email: "ann@example.com" } } }),
}));
jest.mock("../../api/api", () => ({
  __esModule: true,
  default: { get: jest.fn(), post: jest.fn() },
  invalidateGetCache: jest.fn(),
}));
jest.mock("../../utils/toastUtils", () => ({ showSuccessToast: jest.fn(), showErrorToast: jest.fn() }));
jest.mock("../../services/actions/profileActions", () => ({ getProfileSuccess: (x) => x }));
jest.mock("../face/FaceCapture", () => () => null);
jest.mock("./AccountsCard", () => () => null); // has its own test
jest.mock("../../contexts/AuthContext", () => {
  const mockAuth = { user: { user_id: "u1" }, updateUser: jest.fn(), logout: jest.fn() };
  return { mockAuth, AuthContext: require("react").createContext(mockAuth) };
});
const { mockAuth } = require("../../contexts/AuthContext");

const verified = new Uint8Array(37);
verified[32] = 0x05;
const credentials = { create: jest.fn(), get: jest.fn() };

beforeEach(() => {
  jest.clearAllMocks();
  api.get.mockReturnValue(new Promise(() => {}));
  mockAuth.logout.mockReturnValue({ switchedTo: {} });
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

describe("changes only the owner may make", () => {
  const refused = (message) => ({ response: { status: 400, data: { code: "wrong_password", message } } });
  const type = (label, value) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
  const press = (name) => act(async () => { fireEvent.click(screen.getByRole("button", { name })); });

  beforeEach(() => {
    window.localStorage.setItem("connect.deviceUnlock.off", "1");
    window.PublicKeyCredential = { isUserVerifyingPlatformAuthenticatorAvailable: async () => false };
  });

  it("changes the email with the current password, and says why it was refused", async () => {
    await open();
    await press("Change email");
    type("New email", "ann.new@example.com");
    type("Current password", "wrong");
    api.post.mockRejectedValueOnce(refused("Your current password is not right."));
    await press("Save email");
    expect(showErrorToast).toHaveBeenCalledWith("Your current password is not right.");
    type("Current password", "right");
    api.post.mockResolvedValueOnce({ data: { email: "ann.new@example.com" } });
    await press("Save email");
    expect(api.post).toHaveBeenLastCalledWith("auth/changeEmail", { email: "ann.new@example.com", currentPassword: "right" });
    expect(screen.queryByLabelText("Current password")).toBeNull();
  });

  it("deletes the account only after a second step with the password", async () => {
    await open();
    await press("Delete");
    expect(api.post).not.toHaveBeenCalled();
    type("Current password", "secret");
    // Another form starts empty: the typed password doesn't stay around.
    await press("Change email");
    expect(screen.getByLabelText("Current password")).toHaveValue("");
    await press("Delete");
    type("Current password", "secret");
    api.post.mockResolvedValueOnce({ status: 200, data: {} });
    await press("Delete my account");
    expect(api.post).toHaveBeenCalledWith("auth/delete", { currentPassword: "secret" });
    expect(mockAuth.logout).toHaveBeenCalledTimes(1);
  });

  it("shows face login as off after a password change ended it", async () => {
    await open();
    await press("Change password");
    type("Current password", "old-one");
    type("New password", "new-one-1");
    type("New password again", "new-one-1");
    api.post.mockResolvedValueOnce({ data: { accessToken: "t2", faceLoginEnabled: false } });
    await press("Save password");
    expect(mockAuth.updateUser).toHaveBeenCalledWith({ accessToken: "t2" });
    expect(mockAuth.updateUser).toHaveBeenCalledWith({ faceLoginEnabled: false });
  });
});
