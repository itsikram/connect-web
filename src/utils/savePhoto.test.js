import { downloadFileWithProgress } from "./downloadFileWithProgress";
import { enqueueDownload } from "./downloadQueue";
import { photoFileName, savePhoto } from "./savePhoto";

jest.mock("./downloadFileWithProgress", () => ({ downloadFileWithProgress: jest.fn() }));

test("keeps a photo's own name, and gives a nameless one an extension", () => {
  expect(photoFileName("https://x.com/a/My%20cat.png?w=96", "image/png")).toBe("My cat.png");
  expect(photoFileName("https://x.com/api/media/a/abcdefghijkl", "image/webp")).toMatch(/^connect-photo-\d+\.webp$/);
  expect(photoFileName("blob:http://x/123", "")).toMatch(/\.jpg$/);
});

test("downloads the original and hands it to the browser under that name", async () => {
  downloadFileWithProgress.mockResolvedValue({ blob: new Blob(["x"], { type: "image/png" }) });
  URL.createObjectURL = jest.fn(() => "blob:x");
  URL.revokeObjectURL = jest.fn();
  const saved = [];
  const click = jest.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function saveIt() { saved.push(this.download); });
  await savePhoto("https://x.com/cat.png");
  expect(downloadFileWithProgress).toHaveBeenCalledWith("https://x.com/cat.png", "", { saveToDisk: false });
  expect(saved).toEqual(["cat.png"]);
  click.mockRestore();
});

test("a failed download is reported, not swallowed", async () => {
  downloadFileWithProgress.mockRejectedValue(new Error("offline"));
  await expect(savePhoto("https://x.com/cat.png")).rejects.toThrow("offline");
});

test("takes its turn behind a download that is running", async () => {
  downloadFileWithProgress.mockReset().mockRejectedValue(new Error("offline"));
  let finish;
  const video = enqueueDownload("video", () => new Promise((resolve) => { finish = resolve; }));
  const photo = savePhoto("https://x.com/cat.png").catch((error) => error.message);
  expect(downloadFileWithProgress).not.toHaveBeenCalled();
  // Already on this device: nothing to wait for
  await savePhoto("blob:http://x/1").catch(() => {});
  expect(downloadFileWithProgress).toHaveBeenCalledTimes(1);
  finish();
  await video;
  expect(await photo).toBe("offline");
  expect(downloadFileWithProgress).toHaveBeenCalledTimes(2);
});
