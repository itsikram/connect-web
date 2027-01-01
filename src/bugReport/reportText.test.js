import { clock, markCount, placeOf, reportMessage, reportSummary } from "./reportText";

const at = new Date(2027, 0, 1, 9, 5).getTime();
const picture = {
  id: "a",
  platform: "Website",
  page: "/message",
  device: "Chrome 160, Windows",
  createdAt: at,
  note: "",
  errors: ["GET /api/x: 500"],
  shots: [
    { w: 100, h: 200, link: "https://x.test/1", marks: [{ x: 0.1, y: 0.1, w: 0.2, h: 0.1, text: "Too small\nmake it bigger", on: 'button.send "Send"' }] },
  ],
};
const note = { id: "b", platform: "App", page: "Chats", createdAt: at - 1000, note: "Save does nothing", shots: [] };

test("one report: where, what, which part, errors and device", () => {
  expect(reportMessage(picture)).toBe(
    [
      "Connect bug report. Please fix this.",
      "Open the picture links to see it: the numbered marks are drawn on the pictures.",
      "",
      "Where: Website, /message",
      "Picture: https://x.test/1",
      "  Mark 1: Too small",
      "    make it bigger",
      '    Area: top left, left 10%, top 10%, 20% wide, 10% high; on button.send "Send"',
      "Errors just before:",
      "  GET /api/x: 500",
      "Device: Chrome 160, Windows, 2027-01-01 09:05",
    ].join("\n"),
  );
});

test("a written note needs no picture, and says nothing about pictures", () => {
  const text = reportMessage(note);
  expect(text).toContain("Problem: Save does nothing");
  expect(text).not.toMatch(/picture/i);
});

test("several reports go in one message, oldest first", () => {
  const text = reportMessage([picture, note]);
  expect(text).toMatch(/^Connect bug reports \(2\)\. Please fix these\./);
  expect(text.indexOf("Save does nothing")).toBeLessThan(text.indexOf("Too small"));
});

test("a picture that was not uploaded says so", () => {
  const shots = [{ ...picture.shots[0], link: undefined }];
  expect(reportMessage({ ...picture, shots })).toContain("Picture: not uploaded, I attach it by hand");
});

test("a marked moment carries its time in the video", () => {
  const text = reportMessage({ ...note, shots: [{ timeMs: 65000, marks: [], link: "https://x.test/2" }], video: { durationMs: 70000, link: "https://x.test/v" } });
  expect(text).toContain("Picture (video at 1:05): https://x.test/2");
  expect(text).toContain("Video (1:10): https://x.test/v");
});

test("small helpers", () => {
  expect(clock(125400)).toBe("2:05");
  expect(placeOf({ x: 0.4, y: 0.4, w: 0.2, h: 0.2 })).toBe("middle");
  expect(markCount(picture)).toBe(1);
  expect(reportSummary({ ...picture, note: "Hello" })).toBe("Hello · Too small make it bigger");
  expect(reportMessage([])).toBe("");
});
