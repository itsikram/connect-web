import { searchSharedMedia, sharedMediaItems } from "./sharedMedia";

jest.mock("../api/api", () => ({ __esModule: true, default: {} }));

const kinds = (messages) => sharedMediaItems(messages).map((item) => item.kind);

describe("sharedMediaItems", () => {
  it("sorts attachments into photos and files", () => {
    expect(kinds([
      { _id: "1", attachment: "https://x.com/api/media/a/abcdefghijkl/pic.jpg?w=96" },
      { _id: "2", attachment: "https://x.com/api/media/a/abcdefghijkl" },
      { _id: "3", attachment: "https://x.com/report.pdf" },
      { _id: "4", attachment: "https://x.com/voice", messageType: "audio" },
      { _id: "5", attachment: `drive-chat:${"a".repeat(32)}:image` },
      { _id: "6", attachment: `drive-chat:${"a".repeat(32)}:file` },
      { _id: "7", attachment: null, message: "hi" },
    ])).toEqual(["images", "images", "files", "files", "images", "files"]);
  });

  it("finds links in text once each, and keeps a photo with its caption link", () => {
    const items = sharedMediaItems([
      { _id: "1", message: "see https://www.a.com/x. and www.b.com", attachment: "https://x.com/p.png" },
      { _id: "2", message: "again https://www.a.com/x" },
    ]);
    expect(items.map((i) => [i.kind, i.name])).toEqual([
      ["images", "p.png"], ["links", "a.com"], ["links", "b.com"],
    ]);
  });

  it("works with the older server answer and bad data", () => {
    expect(kinds([{ _id: "1", attachment: "https://x.com/p.png", timestamp: "t" }])).toEqual(["images"]);
    expect(sharedMediaItems(null)).toEqual([]);
    expect(sharedMediaItems([{ _id: "1", attachment: "https://x.com/%E0%A4%A.png" }])).toHaveLength(1);
  });
});

it("searches names, addresses and message text", () => {
  const items = sharedMediaItems([
    { _id: "1", message: "My Invoice", attachment: "https://x.com/report.pdf" },
    { _id: "2", message: "https://youtube.com/abc" },
  ]);
  expect(searchSharedMedia(items, " invoice ")).toHaveLength(1);
  expect(searchSharedMedia(items, "YouTube")).toHaveLength(1);
  expect(searchSharedMedia(items, "")).toHaveLength(2);
  expect(searchSharedMedia(items, "zzz")).toHaveLength(0);
});
