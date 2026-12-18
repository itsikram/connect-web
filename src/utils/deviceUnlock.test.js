import {
  DeviceUnlockError,
  forgetRecentUnlock,
  getAppLockEnabled,
  getDeviceLockEnabled,
  isDeviceUnlockAvailable,
  requireDeviceUnlock,
  setAppLockEnabled,
  setDeviceLockEnabled,
} from "./deviceUnlock";

// authenticatorData with the UV flag set (or not) at byte 32.
const authData = (uv) => {
  const bytes = new Uint8Array(37);
  bytes[32] = uv ? 0x05 : 0x01;
  return bytes.buffer;
};

const setup = ({ available = true, secure = true } = {}) => {
  Object.defineProperty(window, "isSecureContext", { value: secure, configurable: true });
  window.PublicKeyCredential = {
    isUserVerifyingPlatformAuthenticatorAvailable: jest.fn().mockResolvedValue(available),
  };
  const credentials = { create: jest.fn(), get: jest.fn() };
  Object.defineProperty(navigator, "credentials", { value: credentials, configurable: true });
  if (!window.crypto?.getRandomValues) {
    Object.defineProperty(window, "crypto", {
      value: { getRandomValues: (a) => a },
      configurable: true,
    });
  }
  return credentials;
};

afterEach(() => {
  forgetRecentUnlock();
  window.localStorage.clear();
  delete window.PublicKeyCredential;
});

it("lets the action through when the device has no lock to check", async () => {
  const credentials = setup({ available: false });
  await expect(requireDeviceUnlock()).resolves.toBe(true);
  expect(credentials.create).not.toHaveBeenCalled();
  expect(credentials.get).not.toHaveBeenCalled();
});

it("is unavailable on an insecure origin", async () => {
  setup({ secure: false });
  await expect(isDeviceUnlockAvailable()).resolves.toBe(false);
});

it("sets up a device credential the first time, then verifies with it", async () => {
  const credentials = setup();
  credentials.create.mockResolvedValue({
    rawId: new Uint8Array([1, 2, 3]).buffer,
    response: { getAuthenticatorData: () => authData(true) },
  });
  await expect(requireDeviceUnlock()).resolves.toBe(true);
  expect(credentials.create.mock.calls[0][0].publicKey.authenticatorSelection).toMatchObject({
    authenticatorAttachment: "platform",
    userVerification: "required",
  });

  credentials.get.mockResolvedValue({ response: { authenticatorData: authData(true) } });
  await expect(requireDeviceUnlock()).resolves.toBe(true);
  const options = credentials.get.mock.calls[0][0].publicKey;
  expect(options.userVerification).toBe("required");
  expect(Array.from(options.allowCredentials[0].id)).toEqual([1, 2, 3]);
});

it("rejects when the device did not verify the user", async () => {
  const credentials = setup();
  window.localStorage.setItem("connect.deviceUnlock.credentialId", "AQID");
  credentials.get.mockResolvedValue({ response: { authenticatorData: authData(false) } });
  await expect(requireDeviceUnlock()).rejects.toMatchObject({ code: "failed" });
});

it("reports a dismissed prompt as cancelled and re-registers after repeated failures", async () => {
  const credentials = setup();
  window.localStorage.setItem("connect.deviceUnlock.credentialId", "AQID");
  const notAllowed = Object.assign(new Error("denied"), { name: "NotAllowedError" });
  credentials.get.mockRejectedValue(notAllowed);

  const first = requireDeviceUnlock();
  await expect(first).rejects.toBeInstanceOf(DeviceUnlockError);
  await expect(first).rejects.toMatchObject({ code: "cancelled" });
  expect(window.localStorage.getItem("connect.deviceUnlock.credentialId")).toBe("AQID");

  await expect(requireDeviceUnlock()).rejects.toMatchObject({ code: "cancelled" });
  expect(window.localStorage.getItem("connect.deviceUnlock.credentialId")).toBeNull();
});

describe("asking less often", () => {
  const uv = { response: { authenticatorData: authData(true) } };
  const ready = () => {
    const credentials = setup();
    window.localStorage.setItem("connect.deviceUnlock.credentialId", "AQID");
    credentials.get.mockResolvedValue(uv);
    return credentials;
  };
  afterEach(() => jest.restoreAllMocks());

  it("opens the second secure message without a prompt, until the page is left", async () => {
    const credentials = ready();
    await requireDeviceUnlock({ reuseWithinMs: 30000 });
    await requireDeviceUnlock({ reuseWithinMs: 30000 });
    expect(credentials.get).toHaveBeenCalledTimes(1);

    jest.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
    document.dispatchEvent(new Event("visibilitychange"));
    await requireDeviceUnlock({ reuseWithinMs: 30000 });
    expect(credentials.get).toHaveBeenCalledTimes(2);
  });

  it("asks again for account changes and once the time is up", async () => {
    const credentials = ready();
    await requireDeviceUnlock();
    await requireDeviceUnlock();
    expect(credentials.get).toHaveBeenCalledTimes(2);
    const now = Date.now();
    jest.spyOn(Date, "now").mockReturnValue(now + 31000);
    await requireDeviceUnlock({ reuseWithinMs: 30000 });
    expect(credentials.get).toHaveBeenCalledTimes(3);
  });

  it("does not remember a cancelled prompt as an unlock", async () => {
    const credentials = ready();
    credentials.get.mockRejectedValueOnce(Object.assign(new Error("no"), { name: "NotAllowedError" }));
    await expect(requireDeviceUnlock({ reuseWithinMs: 30000 })).rejects.toMatchObject({ code: "cancelled" });
    await requireDeviceUnlock({ reuseWithinMs: 30000 });
    expect(credentials.get).toHaveBeenCalledTimes(2);
  });
});

describe("turning the device lock off for this browser", () => {
  it("asks first, then no longer prompts, and turns the app lock off too", async () => {
    const credentials = setup();
    window.localStorage.setItem("connect.deviceUnlock.credentialId", "AQID");
    setAppLockEnabled(true);
    credentials.get.mockRejectedValueOnce(Object.assign(new Error("no"), { name: "NotAllowedError" }));
    await expect(setDeviceLockEnabled(false)).rejects.toMatchObject({ code: "cancelled" });
    expect(getDeviceLockEnabled()).toBe(true);
    expect(getAppLockEnabled()).toBe(true);

    credentials.get.mockResolvedValue({ response: { authenticatorData: authData(true) } });
    await setDeviceLockEnabled(false);
    expect(getDeviceLockEnabled()).toBe(false);
    expect(getAppLockEnabled()).toBe(false);
    await expect(requireDeviceUnlock()).resolves.toBe(true);
    expect(credentials.get).toHaveBeenCalledTimes(2);

    // Turning it back on shows the prompt, though it is still off at that point.
    await setDeviceLockEnabled(true);
    expect(credentials.get).toHaveBeenCalledTimes(3);
    await requireDeviceUnlock();
    expect(credentials.get).toHaveBeenCalledTimes(4);
  });
});
