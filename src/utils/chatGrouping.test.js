import {
  groupInfo,
  isFileNameCaption,
  sameGroup,
  shortTime,
  shouldAnimateMessage,
} from "./chatGrouping";
import { chatSaveFileName, chatSaveKind, chatSaveLabel } from "./chatAttachmentSave";

jest.mock("../api/api", () => ({ __esModule: true, default: { get: jest.fn() } }));

const at = (iso) => new Date(iso).toISOString();

describe("chat grouping", () => {
  // Oldest first, like the chat page.
  const list = [
    { _id: "1", senderId: "them", timestamp: at("2026-12-21T23:59:00") },
    { _id: "2", senderId: "them", timestamp: at("2026-12-22T09:00:00") },
    { _id: "3", senderId: "them", timestamp: at("2026-12-22T09:03:00") },
    { _id: "4", senderId: "me", timestamp: at("2026-12-22T09:04:00") },
    { _id: "5", senderId: "me", timestamp: at("2026-12-22T09:20:00") },
  ];

  test("close messages from one person form a group", () => {
    expect(groupInfo(list, 1)).toEqual({ first: true, last: false });
    expect(groupInfo(list, 2)).toEqual({ first: false, last: true });
  });

  test("a new day, a new person or a long pause start a new group", () => {
    expect(sameGroup(list[0], list[1])).toBe(false);
    expect(groupInfo(list, 3)).toEqual({ first: true, last: true });
    expect(groupInfo(list, 4)).toEqual({ first: true, last: true });
  });

  test("calls never join a group", () => {
    expect(sameGroup({ ...list[2], messageType: "call" }, list[2])).toBe(false);
  });

  test("short times", () => {
    expect(shortTime(at("2026-12-22T18:23:00"))).toBe("6:23 PM");
    expect(shortTime(at("2026-12-22T00:05:00"))).toBe("12:05 AM");
    expect(shortTime("nonsense")).toBe("");
  });

  test("a text that is only the photo's file name is hidden", () => {
    const photo = `drive-chat:${"a".repeat(32)}:image`;
    expect(isFileNameCaption("Screenshot_20261222_010145_com_connect_app_MainActivity.jpg", photo)).toBe(true);
    expect(isFileNameCaption("look at report.pdf", "https://x.test/report.pdf")).toBe(false);
    expect(isFileNameCaption("photo.jpg", "")).toBe(false);
  });

  test("a message pops in once, and only when it is new", () => {
    const now = Date.now();
    expect(shouldAnimateMessage(["n1"], now - 1000, now)).toBe(true);
    expect(shouldAnimateMessage(["n1"], now - 1000, now)).toBe(false);
    expect(shouldAnimateMessage(["old"], now - 60 * 60 * 1000, now)).toBe(false);
    expect(shouldAnimateMessage([undefined], now, now)).toBe(false);
  });
});

describe("saving attachments", () => {
  test("knows what each attachment is", () => {
    expect(chatSaveKind({ attachment: "https://x.test/a/photo.JPG" })).toBe("photo");
    expect(chatSaveKind({ attachment: "https://res.cloudinary.com/x/image/upload/v1/abc" })).toBe("photo");
    expect(chatSaveKind({ attachment: "https://x.test/clip.mp4?sig=1" })).toBe("video");
    expect(chatSaveKind({ attachment: "https://x.test/voice.m4a" })).toBe("audio");
    expect(chatSaveKind({ attachment: "https://x.test/report.pdf" })).toBe("file");
    expect(chatSaveKind({ attachment: `drive-chat:${"a".repeat(32)}:image` })).toBe("photo");
    expect(chatSaveKind({ attachment: `drive-chat:${"a".repeat(32)}:file` })).toBe("file");
    expect(chatSaveKind({ attachment: "" })).toBeNull();
    expect(chatSaveKind({ message: "hi" })).toBeNull();
    expect(chatSaveLabel("photo")).toBe("Save photo");
    expect(chatSaveLabel("file")).toBe("Download file");
  });

  test("file names are safe and keep an extension", () => {
    expect(chatSaveFileName("https://x.test/a/My%20Photo.png", "photo")).toBe("My Photo.png");
    expect(chatSaveFileName("https://x.test/a/raw", "video")).toBe("raw.mp4");
    expect(chatSaveFileName("https://x.test/", "photo", 7)).toBe("connect-photo-7.jpg");
  });
});
