import React from "react";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { Provider } from "react-redux";
import { configureStore } from "@reduxjs/toolkit";

jest.mock("../UserPP", () => () => null);
jest.mock("../modal/ModalContainer", () => ({ children }) => <div>{children}</div>);
// Plain functions that hand over to `mockCalls`: CRA resets jest.fn
// implementations between tests.
const mockCalls = { post: null, toasts: [] };
jest.mock("../../api/api", () => ({
  __esModule: true,
  default: { post: (...args) => mockCalls.post(...args) },
}));
jest.mock("../../utils/requestCache", () => ({
  fetchProfileHasStoryCached: async () => ({ hasStory: "no" }),
}));
jest.mock("../../utils/toastUtils", () => ({
  showSuccessToast: (message) => mockCalls.toasts.push(message),
}));
jest.mock("../../utils/watchCacheManager", () => ({ prependWatch: () => {} }));

const CreateWatch = require("./CreateWatch").default;

const renderComposer = (setWatches) => {
  const store = configureStore({
    reducer: { profile: () => ({ _id: "me", user: { firstName: "Ikram", surname: "Md" } }) },
  });
  const view = render(
    <Provider store={store}>
      <CreateWatch setWatches={setWatches} />
    </Provider>,
  );
  // The card on the page; the window's own caption box has the same hint.
  fireEvent.click(view.container.querySelector(".cp-field"));
  return view;
};

const video = (name = "clip.mp4") => new File(["x"], name, { type: "video/mp4" });
const choose = (container, file) =>
  fireEvent.change(container.querySelector('input[type="file"]'), { target: { files: [file] } });
const postButton = () => screen.getByRole("button", { name: /post to watch/i });
const addVideoArea = (container) => container.querySelector(".cpm-attachment-upload");
const shown = (element) => element.style.display !== "none" && element.parentElement.style.display !== "none";

beforeEach(() => {
  mockCalls.toasts = [];
  global.URL.createObjectURL = () => "blob:preview";
  global.URL.revokeObjectURL = () => {};
});

describe("CreateWatch", () => {
  test('the "Add a video" area is open from the start and posting waits for a video', () => {
    mockCalls.post = async () => ({ status: 200, data: {} });
    const { container } = renderComposer();
    expect(shown(addVideoArea(container))).toBe(true);
    expect(postButton()).toBeDisabled();
  });

  test("a failed upload is explained and another video can be chosen", async () => {
    mockCalls.post = async () => {
      throw Object.assign(new Error("Request failed"), {
        response: { status: 503, data: { error: "Media storage is temporarily unavailable. Please try again later." } },
      });
    };
    const { container } = renderComposer();
    choose(container, video());

    expect(await screen.findByRole("alert")).toHaveTextContent(/temporarily unavailable/i);
    expect(shown(addVideoArea(container))).toBe(true);
    expect(postButton()).toBeDisabled();

    // Second try in the same window works.
    mockCalls.post = async (url) =>
      url === "/upload/video"
        ? { status: 200, data: { secure_url: "https://media.test/clip.mp4" } }
        : { status: 200, data: { data: { _id: "w1" } } };
    choose(container, video());
    await waitFor(() => expect(postButton()).toBeEnabled());
    expect(screen.queryByRole("alert")).toBeNull();
  });

  test("a video over 100 MB is refused before any upload starts", () => {
    let calls = 0;
    mockCalls.post = async () => {
      calls += 1;
      return { status: 200, data: {} };
    };
    const { container } = renderComposer();
    const big = video("big.mp4");
    Object.defineProperty(big, "size", { value: 101 * 1024 * 1024 });
    choose(container, big);

    expect(screen.getByRole("alert")).toHaveTextContent(/too big.*100 MB/i);
    expect(calls).toBe(0);
    expect(shown(addVideoArea(container))).toBe(true);
  });

  test("an uploaded video is posted with its address and shows in the list", async () => {
    const requests = [];
    mockCalls.post = async (url, body) => {
      requests.push({ url, body });
      return url === "/upload/video"
        ? { status: 200, data: { secure_url: "https://media.test/clip.mp4" } }
        : { status: 200, data: { data: { _id: "w1", videoUrl: body.videoUrl } } };
    };
    let list = [{ _id: "old" }];
    const setWatches = (update) => {
      list = update(list);
    };
    const { container } = renderComposer(setWatches);

    choose(container, video());
    await waitFor(() => expect(postButton()).toBeEnabled());
    fireEvent.change(container.querySelector('textarea[name="caption"]'), {
      target: { name: "caption", value: "My clip" },
    });
    fireEvent.click(postButton());

    await waitFor(() => expect(mockCalls.toasts).toHaveLength(1));
    const create = requests.find((request) => request.url === "/watch/create");
    expect(create.body).toMatchObject({ caption: "My clip", videoUrl: "https://media.test/clip.mp4", audience: 1 });
    expect(list.map((item) => item._id)).toEqual(["w1", "old"]);
  });
});
