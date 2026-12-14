import { chatNotificationIcon, chatNotificationName } from "./messagePreview";

jest.mock("./offlineUtils", () => ({ getServerAddress: () => "https://api.test" }));

describe("chatNotificationIcon", () => {
  const senderPP = "https://cdn.test/me.jpg";

  it("is the sender's photo for ordinary messages", () => {
    expect(chatNotificationIcon({ messageType: "text", senderId: "a1", senderPP })).toBe(senderPP);
    expect(chatNotificationIcon({ senderId: "a1" })).toBe("");
    expect(chatNotificationIcon()).toBe("");
  });

  it("is the blurred photo with the lock for secure messages", () => {
    expect(chatNotificationIcon({ messageType: "secure", senderId: "a1", senderPP })).toBe(
      "https://api.test/api/push-avatar/secure/a1.jpg",
    );
  });
});

describe("chatNotificationName", () => {
  const nameOf = (senderName, messageType = "secure") => chatNotificationName({ messageType, senderName });

  it("is the full name for ordinary messages", () => {
    expect(nameOf("Md Ikram", "text")).toBe("Md Ikram");
    expect(chatNotificationName()).toBe("");
  });

  it("is only the first three letters for secure messages", () => {
    expect(nameOf("Md Ikram")).toBe("Md I•••");
    expect(nameOf("Ali")).toBe("Al•••");
    expect(nameOf("")).toBe("");
  });
});
