import React from "react";
import { render, screen, fireEvent, waitFor, act } from "@testing-library/react";
import { Provider } from "react-redux";
import { configureStore } from "@reduxjs/toolkit";

jest.mock("../UserPP", () => () => null);
jest.mock("../modal/ModalContainer", () => ({ children }) => <div>{children}</div>);
jest.mock("./MentionInput", () => ({ value, onChange }) => (
  <textarea aria-label="caption" name="caption" value={value} onChange={onChange} />
));
jest.mock("../../hooks/useSpeechToText", () => () => ({ listening: false, interim: "", supported: false, toggle: () => {} }));
jest.mock("../../api/api", () => ({ __esModule: true, default: { get: async () => ({ data: [] }), post: null } }));
jest.mock("../../utils/requestCache", () => ({
  fetchProfileHasStoryCached: async () => ({ hasStory: "no" }),
  prependProfilePostCache: () => {},
}));
jest.mock("../../utils/cacheManager", () => ({ prependCachedPost: () => {} }));
jest.mock("../../services/geminiService", () => ({ generatePostCaption: jest.fn(), helpMeWritePost: jest.fn() }));

const api = require("../../api/api").default;
const { generatePostCaption } = require("../../services/geminiService");
const CreatePost = require("./CreatePost").default;

const address = (n) => `https://files.test/api/media/drive1/photo-number-${n}/p.jpg`;
let sent;
let answer;
const open = async (photos = 0) => {
  sent = [];
  let uploads = 0;
  answer = async () => ({ data: { caption: "Blossoms by the lake" } });
  api.post = async (url, body) => {
    if (url === "/upload/") return { status: 200, data: { secure_url: address((uploads += 1)) } };
    sent.push([url, body]);
    return answer();
  };
  const store = configureStore({
    reducer: {
      profile: () => ({ _id: "me", user: { firstName: "Ikram", surname: "Md" } }),
      setting: () => ({ language: "bn" }),
    },
  });
  const { container } = render(<Provider store={store}><CreatePost /></Provider>);
  fireEvent.click(screen.getByPlaceholderText("What's on your mind, Ikram?"));
  if (photos) {
    const files = Array.from({ length: photos }, (_, i) => new File(["x"], `${i}.jpg`, { type: "image/jpeg" }));
    await act(async () => {
      fireEvent.change(container.querySelector('input[type="file"]'), { target: { files } });
    });
    await waitFor(() => expect(container.querySelectorAll(".attachment-preview-gallery img")).toHaveLength(photos));
  }
  return screen.getByLabelText("caption");
};
const write = () => act(async () => { fireEvent.click(screen.getByRole("button", { name: /write caption/i })); });

test("the uploaded photos are what the caption is written from", async () => {
  const caption = await open(2);
  fireEvent.change(caption, { target: { name: "caption", value: "spring" } });
  await write();
  expect(sent).toHaveLength(1);
  expect(sent[0][0]).toBe("/ai-chat/photo-caption");
  expect(sent[0][1]).toMatchObject({ urls: [address(1), address(2)], draft: "spring", language: "bn" });
  expect(caption.value).toBe("Blossoms by the lake");
  expect(generatePostCaption).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: /undo/i }));
  expect(caption.value).toBe("spring");
});

test("a failure is shown and the draft stays", async () => {
  const caption = await open(1);
  fireEvent.change(caption, { target: { name: "caption", value: "my words" } });
  answer = async () => { throw { response: { status: 429, data: { message: "AI is busy right now. Try again in a minute." } } }; };
  await write();
  expect(caption.value).toBe("my words");
  expect(screen.getByRole("status").textContent).toBe("AI is busy right now. Try again in a minute.");
});

test("without a photo a failure does not put a stock line in the post", async () => {
  const caption = await open();
  generatePostCaption.mockImplementation(async () => { throw new Error("no credit for org_1"); });
  await write();
  expect(generatePostCaption.mock.calls[0][2]).toEqual({ stockLine: false });
  expect(sent).toHaveLength(0);
  expect(caption.value).toBe("");
  expect(screen.getByRole("status").textContent).toMatch(/could not write a caption/);
});

test("words typed while the AI writes are kept", async () => {
  const caption = await open(1);
  let finish;
  answer = () => new Promise((resolve) => { finish = resolve; });
  await write();
  fireEvent.change(caption, { target: { name: "caption", value: "typed" } });
  await act(async () => { finish({ data: { caption: "Late" } }); });
  expect(caption.value).toBe("typed");
});
