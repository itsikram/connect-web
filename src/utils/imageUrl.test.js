import { imageAtWidth, screenImage, sizedImage } from "./imageUrl";
import { sanitizeProfileImageUrl } from "./profileImage";

const PHOTO = "https://onlinestorefrontsigns.com/api/media/drive1/1hlCFdk2YVqIOECXKb0Z8q/photo.jpg";

const setScreen = (density, width) => {
  Object.defineProperty(window, "devicePixelRatio", { value: density, configurable: true });
  Object.defineProperty(window, "innerWidth", { value: width, configurable: true });
};
beforeEach(() => setScreen(1, 1280));

test("our uploads get the next size up", () => {
  expect(imageAtWidth(PHOTO, 60)).toBe(`${PHOTO}?w=96`);
  expect(imageAtWidth(PHOTO, 640)).toBe(`${PHOTO}?w=640`);
  expect(imageAtWidth(PHOTO, 641)).toBe(`${PHOTO}?w=960`);
  expect(imageAtWidth(PHOTO, 9000)).toBe(`${PHOTO}?w=1920`);
});

test("sizing twice does not stack", () => {
  expect(imageAtWidth(imageAtWidth(PHOTO, 60), 640)).toBe(`${PHOTO}?w=640`);
});

test("sharp screens get more pixels, up to double", () => {
  setScreen(2, 390);
  expect(sizedImage(PHOTO, 60)).toBe(`${PHOTO}?w=192`);
  setScreen(3.5, 390);
  expect(sizedImage(PHOTO, 60)).toBe(`${PHOTO}?w=192`);
  expect(screenImage(PHOTO, 680)).toBe(`${PHOTO}?w=960`);
  setScreen(1, 1600);
  expect(screenImage(PHOTO, 680)).toBe(`${PHOTO}?w=960`);
});

test("everything else is left alone", () => {
  for (const url of [
    "",
    null,
    undefined,
    "/assets/images/default-profile-pic.png",
    "blob:https://connect-bd.online/123",
    "data:image/png;base64,AAAA",
    "https://res.cloudinary.com/x/image/upload/v1/a.jpg",
    "https://lh3.googleusercontent.com/a/abc=s96-c",
    "https://onlinestorefrontsigns.com/api/media/drive1/1hlCFdk2YVqIOECXKb0Z8q/clip.mp4",
    "https://onlinestorefrontsigns.com/api/media/status",
  ]) {
    expect(imageAtWidth(url, 100)).toBe(url);
  }
});

test("avatars: ours are resized, Google's keep their own rule", () => {
  expect(sanitizeProfileImageUrl(PHOTO, 160)).toBe(`${PHOTO}?w=192`);
  expect(sanitizeProfileImageUrl(PHOTO)).toBe(PHOTO);
  expect(sanitizeProfileImageUrl("https://lh3.googleusercontent.com/a/abc=s96-c", 160)).toBe(
    "https://lh3.googleusercontent.com/a/abc=s160-c",
  );
});
