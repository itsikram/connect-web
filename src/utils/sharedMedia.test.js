import {
  countByKind,
  fileTypeLabel,
  groupByMonth,
  isPlayable,
  linkPath,
  searchSharedMedia,
  sharedMediaItems,
} from "./sharedMedia";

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

describe("for the phone screen", () => {
  const items = sharedMediaItems([
    { _id: "1", senderId: "me", attachment: "https://x.com/api/media/a/b/voice.m4a", messageType: "audio", timestamp: "2026-12-20T10:00:00" },
    { _id: "2", senderId: "ana", attachment: "https://x.com/song.mp3", timestamp: "2026-12-02T10:00:00" },
    { _id: "3", senderId: "ana", attachment: "https://x.com/Bill%20May.pdf", timestamp: "2026-11-30T10:00:00" },
    { _id: "4", senderId: "me", attachment: "https://x.com/p.png", message: "https://a.com/x", timestamp: "2025-12-05T10:00:00" },
    { _id: "5", senderId: "me", attachment: "https://x.com/q.png", timestamp: "not a date" },
  ]);

  it("counts each kind and keeps who sent it", () => {
    expect(countByKind(items)).toEqual({ images: 2, files: 3, links: 1 });
    expect(countByKind([])).toEqual({ images: 0, files: 0, links: 0 });
    expect(items[0].senderId).toBe("me");
  });

  it("knows what can be played and names the type of a file", () => {
    expect(items.filter(isPlayable).map((i) => i.name)).toEqual(["Voice message", "song.mp3"]);
    expect(items.map(fileTypeLabel).slice(0, 3)).toEqual(["", "MP3", "PDF"]);
  });

  it("groups by month, across a new year and with a broken date", () => {
    const groups = groupByMonth(items, new Date("2026-12-21T12:00:00"));
    expect(groups.map((g) => g.label)).toEqual([
      "This month", "Last month", new Date("2025-12-05T10:00:00").toLocaleDateString(undefined, { month: "long", year: "numeric" }), "Earlier",
    ]);
    expect(groups[1].items).toEqual([{ item: items[2], index: 2 }]);
    expect(groupByMonth(items.slice(2, 3), new Date("2027-01-01T12:00:00"))[0].label).not.toBe("Last month");
    expect(groupByMonth(items.slice(0, 1), new Date("2027-01-01T12:00:00"))[0].label).toBe("Last month");
  });

  it("shows a link's path in readable letters", () => {
    expect(linkPath("https://bn.wikipedia.org/wiki/%E0%A6%A2%E0%A6%BE%E0%A6%95%E0%A6%BE")).toBe("wiki/ঢাকা");
    expect(linkPath("https://a.com")).toBe("");
    expect(linkPath("https://a.com/%E0%A4%A")).toBe("%E0%A4%A");
  });
});
