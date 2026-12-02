import React from "react";
import { render, screen, fireEvent, waitFor, act } from "@testing-library/react";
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
jest.mock("../../api/api", () => ({
  __esModule: true,
  // Plain functions: CRA resets jest.fn implementations between tests.
  default: { get: async () => ({ data: [] }), post: async () => ({}) },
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

const { helpMeWritePost } = require("../../services/geminiService");
const CreatePost = require("./CreatePost").default;

const renderComposer = () => {
  const store = configureStore({
    reducer: {
      profile: () => ({ _id: "me", user: { firstName: "Ikram", surname: "Md" } }),
      setting: () => ({ language: "eng" }),
    },
  });
  render(
    <Provider store={store}>
      <CreatePost />
    </Provider>,
  );
  fireEvent.click(screen.getByPlaceholderText("What's on your mind, Ikram?"));
  return screen.getByLabelText("caption");
};

const pick = (label) => {
  fireEvent.click(screen.getByRole("button", { name: /help me write/i }));
  fireEvent.click(screen.getByRole("menuitem", { name: label }));
};

describe("CreatePost: Help me write", () => {
  beforeEach(() => helpMeWritePost.mockReset());

  test("styles are disabled until there is a draft", () => {
    renderComposer();
    fireEvent.click(screen.getByRole("button", { name: /help me write/i }));
    expect(screen.getByRole("menuitem", { name: "Improve" })).toBeDisabled();
    expect(screen.getByText(/write a few words first/i)).toBeInTheDocument();
  });

  test("rewrites the draft and can undo it", async () => {
    helpMeWritePost.mockResolvedValue("Had a wonderful day at the beach!");
    const input = renderComposer();
    fireEvent.change(input, { target: { name: "caption", value: "beach day was good" } });

    pick("Improve");
    await waitFor(() => expect(input).toHaveValue("Had a wonderful day at the beach!"));
    expect(helpMeWritePost).toHaveBeenCalledWith({
      draft: "beach day was good",
      mode: "improve",
      preferredLanguage: "eng",
    });

    fireEvent.click(screen.getByRole("button", { name: /undo/i }));
    expect(input).toHaveValue("beach day was good");
    expect(screen.queryByRole("button", { name: /undo/i })).toBeNull();
  });

  test("keeps the draft and shows the error when AI fails", async () => {
    helpMeWritePost.mockRejectedValue(new Error("No API key configured for Gemini."));
    const input = renderComposer();
    fireEvent.change(input, { target: { name: "caption", value: "my draft" } });

    pick("Make shorter");
    expect(await screen.findByText(/no api key configured/i)).toBeInTheDocument();
    expect(input).toHaveValue("my draft");
  });

  test("never overwrites text typed while AI was writing", async () => {
    let resolve;
    helpMeWritePost.mockImplementation(() => new Promise((r) => { resolve = r; }));
    const input = renderComposer();
    fireEvent.change(input, { target: { name: "caption", value: "first" } });

    pick("Improve");
    fireEvent.change(input, { target: { name: "caption", value: "first and more" } });
    await act(async () => resolve("Rewritten"));

    expect(input).toHaveValue("first and more");
    expect(screen.getByText(/draft changed while ai was writing/i)).toBeInTheDocument();
  });
});
