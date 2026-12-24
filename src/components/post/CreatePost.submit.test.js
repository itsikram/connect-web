import React from "react";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { Provider } from "react-redux";
import { configureStore } from "@reduxjs/toolkit";

jest.mock("../UserPP", () => () => null);
jest.mock("../modal/ModalContainer", () => ({ children }) => <div>{children}</div>);
jest.mock("./MentionInput", () => ({ value, onChange, placeholder }) => (
  <textarea
    aria-label="caption"
    name="caption"
    placeholder={placeholder}
    value={value}
    onChange={onChange}
  />
));
jest.mock("../../hooks/useSpeechToText", () => () => ({
  listening: false,
  interim: "",
  supported: false,
  toggle: () => {},
}));
// Plain functions that hand over to `mockCalls`: CRA resets jest.fn
// implementations between tests.
const mockCalls = { post: null };
jest.mock("../../api/api", () => ({
  __esModule: true,
  default: {
    get: async () => ({ data: [] }),
    post: (...args) => mockCalls.post(...args),
  },
}));
jest.mock("../../utils/requestCache", () => ({
  fetchProfileHasStoryCached: async () => ({ hasStory: "no" }),
  prependProfilePostCache: () => {},
}));
jest.mock("../../utils/cacheManager", () => ({ prependCachedPost: () => {} }));
jest.mock("../../services/geminiService", () => ({
  generatePostCaption: jest.fn(),
  helpMeWritePost: jest.fn(),
}));

const CreatePost = require("./CreatePost").default;

const renderComposer = () => {
  const store = configureStore({
    reducer: {
      profile: () => ({ _id: "me", user: { firstName: "Ikram", surname: "Md" } }),
      setting: () => ({ language: "eng" }),
      posts: (state = []) => state,
    },
  });
  const view = render(
    <Provider store={store}>
      <CreatePost />
    </Provider>,
  );
  fireEvent.click(screen.getByPlaceholderText("What's on your mind, Ikram?"));
  return { ...view, caption: screen.getByLabelText("caption") };
};

const postButton = () => screen.getByRole("button", { name: /^post$/i });
const fileInput = (container) => container.querySelector('input[type="file"]');
const choose = (container, ...files) =>
  fireEvent.change(fileInput(container), { target: { files } });
const picture = (name) => new File(["x"], name, { type: "image/jpeg" });
const previews = (container) =>
  [...container.querySelectorAll(".attachment-preview-gallery img")].map((img) => img.getAttribute("src"));

// Requests are recorded as { url, fields } with the form turned into an object.
const recordRequests = (answer) => {
  const requests = [];
  mockCalls.post = async (url, body) => {
    const fields = body instanceof FormData ? Object.fromEntries(body.entries()) : body;
    requests.push({ url, fields });
    return answer(url, fields, requests);
  };
  return requests;
};
const created = (fields) => ({
  status: 200,
  data: { post: { _id: "p1", caption: fields.caption, photos: fields.photos || null } },
});

describe("CreatePost: posting", () => {
  test("an empty composer cannot be posted", () => {
    const requests = recordRequests(() => ({ status: 200, data: {} }));
    const { caption } = renderComposer();
    expect(postButton()).toBeDisabled();

    fireEvent.change(caption, { target: { name: "caption", value: "   " } });
    expect(postButton()).toBeDisabled();

    fireEvent.change(caption, { target: { name: "caption", value: "Hello" } });
    expect(postButton()).toBeEnabled();
    expect(requests).toHaveLength(0);
  });

  test('a text post sends no picture, never the text "null"', async () => {
    const requests = recordRequests((url, fields) => created(fields));
    const { caption } = renderComposer();
    fireEvent.change(caption, { target: { name: "caption", value: "Just words" } });
    fireEvent.click(postButton());

    await waitFor(() => expect(requests).toHaveLength(1));
    expect(requests[0].url).toBe("/post/create/");
    expect(requests[0].fields).toMatchObject({ caption: "Just words", photos: "", gallery: "[]", audience: "3" });
  });

  test("adding more pictures keeps the ones already chosen", async () => {
    let uploads = 0;
    const requests = recordRequests((url, fields) => {
      if (url === "/upload/") {
        uploads += 1;
        return { status: 200, data: { secure_url: `https://media.test/${uploads}.jpg` } };
      }
      return created(fields);
    });
    const { container, caption } = renderComposer();

    choose(container, picture("one.jpg"));
    await waitFor(() => expect(previews(container)).toEqual(["https://media.test/1.jpg"]));

    choose(container, picture("two.jpg"), picture("three.jpg"));
    await waitFor(() =>
      expect(previews(container)).toEqual([
        "https://media.test/1.jpg",
        "https://media.test/2.jpg",
        "https://media.test/3.jpg",
      ]),
    );

    fireEvent.change(caption, { target: { name: "caption", value: "Three pictures" } });
    fireEvent.click(postButton());
    await waitFor(() => expect(requests.some((request) => request.url === "/post/create/")).toBe(true));
    const sent = requests.find((request) => request.url === "/post/create/").fields;
    expect(sent.photos).toBe("https://media.test/1.jpg");
    expect(JSON.parse(sent.gallery)).toEqual(["https://media.test/2.jpg", "https://media.test/3.jpg"]);
  });

  test("a failed upload is explained and never posted as a picture", async () => {
    const requests = recordRequests((url, fields) => {
      if (url === "/upload/") {
        throw Object.assign(new Error("Request failed"), {
          response: { status: 503, data: { error: "Media storage is temporarily unavailable. Please try again later." } },
        });
      }
      return created(fields);
    });
    const { container, caption } = renderComposer();

    choose(container, picture("one.jpg"));
    expect(await screen.findByRole("alert")).toHaveTextContent(/temporarily unavailable/i);
    expect(previews(container)).toEqual([]);
    // The "Add Photos/Videos" area is back, so another file can be chosen.
    expect(container.querySelector(".cpm-attachment-upload").style.display).not.toBe("none");
    // Nothing to post yet: the failed picture is not a picture.
    expect(postButton()).toBeDisabled();

    fireEvent.change(caption, { target: { name: "caption", value: "Words only then" } });
    fireEvent.click(postButton());
    await waitFor(() => expect(requests.some((request) => request.url === "/post/create/")).toBe(true));
    expect(requests.find((request) => request.url === "/post/create/").fields.photos).toBe("");
  });

  test("a video is uploaded and posted with its address", async () => {
    const requests = recordRequests((url, fields) =>
      url === "/upload/video"
        ? { status: 200, data: { secure_url: "https://media.test/clip.mp4" } }
        : created(fields),
    );
    const { container } = renderComposer();

    choose(container, new File(["x"], "clip.mp4", { type: "video/mp4" }));
    await waitFor(() => expect(container.querySelector(".cpm-attachment-preview video")).not.toBeNull());
    expect(postButton()).toBeEnabled();

    fireEvent.click(postButton());
    await waitFor(() => expect(requests.some((request) => request.url === "/post/create/")).toBe(true));
    expect(requests.find((request) => request.url === "/post/create/").fields).toMatchObject({
      photos: "https://media.test/clip.mp4",
      gallery: "[]",
    });
  });

  test("a file over 100 MB is refused before any upload starts", async () => {
    const requests = recordRequests(() => ({ status: 200, data: {} }));
    const { container } = renderComposer();
    const big = new File(["x"], "big.mp4", { type: "video/mp4" });
    Object.defineProperty(big, "size", { value: 101 * 1024 * 1024 });

    choose(container, big);
    expect(await screen.findByRole("alert")).toHaveTextContent(/too big/i);
    expect(requests).toHaveLength(0);
  });

  test("when posting fails the draft stays and the reason is shown", async () => {
    recordRequests(() => {
      throw Object.assign(new Error("Request failed"), {
        response: { status: 400, data: { message: "Write something or add a photo or video first." } },
      });
    });
    const { caption } = renderComposer();
    fireEvent.change(caption, { target: { name: "caption", value: "Keep me" } });
    fireEvent.click(postButton());

    expect(await screen.findByRole("alert")).toHaveTextContent(/write something/i);
    expect(screen.getByLabelText("caption")).toHaveValue("Keep me");
    expect(postButton()).toBeEnabled();
  });
});
