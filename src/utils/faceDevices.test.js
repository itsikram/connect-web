import { faceDeviceTokens, rememberFaceDevice } from "./faceDevices";
import { clearAllStorage, clearStorageCache, FACE_DEVICES_KEY } from "./storageUtils";

beforeEach(() => {
  localStorage.clear();
  clearStorageCache();
});

it("keeps one token per account, also after everything is cleared at logout", () => {
  rememberFaceDevice("ann", "a1");
  rememberFaceDevice("bob", "b1");
  rememberFaceDevice("ann", "a2");
  localStorage.setItem("something", "else");
  clearAllStorage();
  expect(localStorage.getItem("something")).toBeNull();
  expect(faceDeviceTokens()).toEqual(["a2", "b1"]);
});

it("drops the token when face login is off", () => {
  rememberFaceDevice("ann", "a1");
  rememberFaceDevice("bob", undefined);
  rememberFaceDevice("", "x");
  expect(faceDeviceTokens()).toEqual(["a1"]);
  rememberFaceDevice("ann", undefined);
  expect(faceDeviceTokens()).toEqual([]);
});

it("keeps the newest twenty and survives a broken entry", () => {
  for (let i = 0; i < 25; i += 1) rememberFaceDevice(`user${i}`, `t${i}`);
  expect(faceDeviceTokens()).toHaveLength(20);
  expect(faceDeviceTokens()[0]).toBe("t24");
  localStorage.setItem(FACE_DEVICES_KEY, "{broken");
  expect(faceDeviceTokens()).toEqual([]);
});
