import {
  resolveMessageSoundSrc,
  resolveRingtoneIdForCaller,
} from "./connectSounds";
import { normalizeConnectChatSettings } from "./chatThemes";
import { setConnectChatSettingsLocal } from "./connectChatSettings";
import {
  CONNECT_RINGTONES,
  normalizeConnectNotificationSound,
  normalizeConnectRingtone,
} from "../config/notificationSounds";

describe("per-connection sounds", () => {
  beforeEach(() => window.localStorage.clear());

  test("normalizers keep only valid choices", () => {
    expect(normalizeConnectRingtone(3)).toBe(3);
    expect(normalizeConnectRingtone("5")).toBe(5);
    expect(normalizeConnectRingtone(0)).toBeNull();
    expect(normalizeConnectRingtone(9)).toBeNull();
    expect(normalizeConnectRingtone(null)).toBeNull();
    expect(normalizeConnectNotificationSound("Chime")).toBe("chime");
    expect(normalizeConnectNotificationSound("none")).toBe("none");
    expect(normalizeConnectNotificationSound("default")).toBeNull();
    expect(normalizeConnectNotificationSound("nope")).toBeNull();
  });

  test("chat settings carry the sounds and old entries default to null", () => {
    expect(normalizeConnectChatSettings({ themeId: "classic" })).toMatchObject({
      ringtone: null,
      notificationSound: null,
    });
    expect(
      normalizeConnectChatSettings({ ringtone: 2, notificationSound: "bell" }),
    ).toMatchObject({ ringtone: 2, notificationSound: "bell" });
  });

  test("ringtone picker lists 5 unique ringtones", () => {
    expect(CONNECT_RINGTONES.map((tone) => tone.id)).toEqual([1, 2, 3, 4, 5]);
  });

  test("caller's ringtone wins, else my default", () => {
    const settings = {
      ringtone: 2,
      connectChatSettings: { c1: { ringtone: 4 }, c2: { notificationSound: "pop" } },
    };
    expect(resolveRingtoneIdForCaller({ userId: "me", callerId: "c1", settings })).toBe(4);
    expect(resolveRingtoneIdForCaller({ userId: "me", callerId: "c2", settings })).toBe(2);
    expect(resolveRingtoneIdForCaller({ userId: "me", settings })).toBe(2);
    expect(resolveRingtoneIdForCaller({})).toBe(1);
  });

  test("message sound per sender; Silent gives no sound", () => {
    const settings = {
      connectChatSettings: { c1: { notificationSound: "chime" }, c2: { notificationSound: "none" } },
    };
    expect(resolveMessageSoundSrc({ userId: "me", senderId: "c1", settings })).toBe(
      "/assets/audio/notify-chime.wav",
    );
    expect(resolveMessageSoundSrc({ userId: "me", senderId: "c2", settings })).toBeNull();
    expect(resolveMessageSoundSrc({ userId: "me", senderId: "c3", settings })).toBe(
      "/assets/audio/notification_sound.wav",
    );
  });

  test("a local choice counts until the server copy loads; then the server wins", () => {
    setConnectChatSettingsLocal("me", "c1", { notificationSound: "bell" });
    expect(resolveMessageSoundSrc({ userId: "me", senderId: "c1", settings: {} })).toBe(
      "/assets/audio/notify-bell.wav",
    );
    const fromServer = { connectChatSettings: { c1: { notificationSound: "ping" } } };
    expect(resolveMessageSoundSrc({ userId: "me", senderId: "c1", settings: fromServer })).toBe(
      "/assets/audio/notify-ping.wav",
    );
  });
});
