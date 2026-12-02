import { messageCopyText, messageLinks } from "./messageCopy";

describe("messageLinks", () => {
  it("finds links in text and trims trailing punctuation", () => {
    expect(
      messageLinks({ message: "see https://a.com/x?y=1, and www.b.org." }),
    ).toEqual(["https://a.com/x?y=1", "https://www.b.org"]);
  });

  it("adds a public attachment and drops duplicates", () => {
    expect(
      messageLinks({
        message: "(https://c.com/p) https://c.com/p",
        attachment: "https://cdn.example.com/x.png",
      }),
    ).toEqual(["https://c.com/p", "https://cdn.example.com/x.png"]);
  });

  it("skips private Drive attachments", () => {
    expect(
      messageLinks({
        message: "no links",
        attachment: `drive-chat:${"a".repeat(32)}:image`,
      }),
    ).toEqual([]);
  });
});

describe("messageCopyText", () => {
  it("prefers the text, falls back to a public attachment link", () => {
    expect(messageCopyText({ message: "  hi  ", attachment: "https://x/y" })).toBe("hi");
    expect(messageCopyText({ message: "", attachment: "https://x/y" })).toBe("https://x/y");
    expect(messageCopyText({ message: "", attachment: "drive-chat:abc:file" })).toBe("");
  });
});
