import React from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import PostImage from "./PostImage";
import PostGallery from "./PostGallery";
import { isVideoFileUrl } from "../../utils/imageUrl";

const MEDIA = "https://onlinestorefrontsigns.com/api/media/drive1/1fw6-FccWywYYktbdCNU00";
const VIDEO = `${MEDIA}/video-1797693623020-funny-452.mp4`;
const PHOTO = `${MEDIA}/image-1797694116619-funny-402.jpg`;

const show = (node) => render(<MemoryRouter>{node}</MemoryRouter>);

test("video links are told apart from pictures", () => {
  expect(isVideoFileUrl(VIDEO)).toBe(true);
  expect(isVideoFileUrl(`${VIDEO}?w=960`)).toBe(true);
  expect(isVideoFileUrl("https://x.com/CLIP.MOV#t=1")).toBe(true);
  expect(isVideoFileUrl(PHOTO)).toBe(false);
  expect(isVideoFileUrl("https://x.com/my.mp4.jpg")).toBe(false);
  expect(isVideoFileUrl(null)).toBe(false);
});

test("a post whose photo is a video file plays it", () => {
  const { container } = show(<PostImage src={VIDEO} postId="1" />);
  expect(container.querySelector("video").getAttribute("src")).toBe(`${VIDEO}#t=0.1`);
  expect(container.querySelector("img")).toBeNull();
});

test("a photo is still a picture that opens the post", () => {
  const { container } = show(<PostImage src={PHOTO} postId="1" />);
  expect(container.querySelector("a[href='/post/1'] img")).not.toBeNull();
  expect(container.querySelector("video")).toBeNull();
});

test("a video that fails can be tried again", () => {
  const load = jest.spyOn(window.HTMLMediaElement.prototype, "load").mockImplementation(() => {});
  const { container } = show(<PostImage src={VIDEO} postId="1" />);
  fireEvent.error(container.querySelector("video"));
  fireEvent.click(screen.getByLabelText("Reload post video"));
  expect(load).toHaveBeenCalled();
  expect(screen.queryByLabelText("Reload post video")).toBeNull();
  load.mockRestore();
});

test("a gallery plays its videos and links its photos", () => {
  const { container } = show(<PostGallery postId="1" photos={{ primary: PHOTO, gallery: [VIDEO] }} />);
  expect(container.querySelectorAll("a img")).toHaveLength(1);
  expect(container.querySelectorAll("video")).toHaveLength(1);
  expect(container.querySelector("a video")).toBeNull();
});
