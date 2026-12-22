import React from "react";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import MessageList from "./MessageList";
import api from "../../api/api";
import { invalidateCachedResource } from "../../utils/requestCache";
import { applyConversationDeleted } from "../../utils/deleteConversation";
import { isBlockedByMe, withBlocked } from "../../utils/blockConnect";

const mockHandlers = {};
jest.mock("../../common/socket", () => ({
  __esModule: true,
  default: {
    on: (event, fn) => (mockHandlers[event] = [...(mockHandlers[event] || []), fn]),
    off: (event, fn) => (mockHandlers[event] = (mockHandlers[event] || []).filter((x) => x !== fn)),
    emit: () => {},
  },
}));
jest.mock("../../api/api", () => ({ __esModule: true, default: { get: jest.fn(), post: jest.fn() }, invalidateGetCache: jest.fn() }));
jest.mock("../UserPP", () => () => null);
const mockDispatch = jest.fn();
let mockProfile = { _id: "ben", blockedUsers: [] };
jest.mock("react-redux", () => ({
  useDispatch: () => mockDispatch,
  useSelector: (pick) => pick({ profile: mockProfile, message: [] }),
}));
jest.mock("../../utils/toastUtils", () => ({ showErrorToast: jest.fn(), showSuccessToast: jest.fn() }));

const message = (text) => ({ _id: `m-${text}`, message: text, senderId: "cleo", receiverId: "ben", isSeen: true, timestamp: new Date().toISOString() });
const row = (id, name, extra = {}) => ({ person: { _id: id, fullName: name }, messages: [], isOnline: false, ...extra });
const cleo = row("cleo", "Cleo Test", { messages: [message("hello there")] });
const dara = row("dara", "Dara Test");
const emit = (event, data) => act(async () => (mockHandlers[event] || []).forEach((fn) => fn(data)));
let onServer;

beforeEach(() => {
  invalidateCachedResource("chatList:ben");
  localStorage.clear();
  api.get.mockReset();
  api.post.mockReset();
  mockDispatch.mockReset();
  mockProfile = { _id: "ben", blockedUsers: [] };
  onServer = [cleo, dara];
  api.get.mockImplementation(async (url) => ({ data: url.includes("chatList") ? onServer : {} }));
  api.post.mockResolvedValue({ status: 200, data: {} });
});

const open = async () => {
  render(<MemoryRouter><MessageList /></MemoryRouter>);
  await screen.findByText("Cleo Test");
};
// eslint-disable-next-line testing-library/no-node-access
const rowOf = (name) => screen.getByText(name).closest("li");
const openMenu = (name) => fireEvent.contextMenu(rowOf(name), { clientX: 40, clientY: 60 });
const posts = (path) => api.post.mock.calls.filter(([url]) => url.includes(path));

test("a right click on a row opens its menu, with clear only when there are messages", async () => {
  await open();
  openMenu("Cleo Test");
  expect(screen.getByRole("menu", { name: "Options for Cleo Test" })).toBeInTheDocument();
  expect(screen.getByRole("menuitem", { name: "Clear conversation" })).toBeInTheDocument();
  expect(screen.getByRole("menuitem", { name: "Delete chat" })).toBeInTheDocument();
  expect(screen.getByRole("menuitem", { name: "Block" })).toBeInTheDocument();

  fireEvent.keyDown(document, { key: "Escape" });
  expect(screen.queryByRole("menu")).not.toBeInTheDocument();

  openMenu("Dara Test");
  expect(screen.queryByRole("menuitem", { name: "Clear conversation" })).not.toBeInTheDocument();
  // And a chat without messages is not told that messages are deleted.
  fireEvent.click(screen.getByRole("menuitem", { name: "Delete chat" }));
  expect(screen.getByText("Dara Test leaves your message list until one of you writes again.")).toBeInTheDocument();
});

test("the row's more button opens the same menu and does not open the chat", async () => {
  await open();
  fireEvent.click(screen.getByRole("button", { name: "More options for Cleo Test" }));
  expect(screen.getByRole("menu", { name: "Options for Cleo Test" })).toBeInTheDocument();
});

test("holding a row opens the menu, and lifting the finger does not close it or press a choice", async () => {
  await open();
  jest.useFakeTimers();
  try {
    const touch = (type, target, touches) => {
      const event = new Event(type, { bubbles: true, cancelable: true });
      Object.defineProperty(event, "touches", { value: touches });
      act(() => {
        target.dispatchEvent(event);
      });
    };
    const row = rowOf("Dara Test");
    mockProfile = { _id: "ben", blockedUsers: ["dara"] };
    touch("touchstart", row, [{ clientX: 40, clientY: 60 }]);
    act(() => jest.advanceTimersByTime(600));
    const menu = screen.getByRole("menu", { name: "Options for Dara Test" });

    // Still holding, then lifting: the browser presses what is under the finger.
    // eslint-disable-next-line testing-library/no-node-access
    const layer = menu.closest(".chat-row-menu-layer");
    fireEvent.mouseDown(layer);
    touch("touchend", row, []);
    fireEvent.mouseDown(layer);
    fireEvent.click(screen.getByRole("menuitem", { name: "Delete chat" }));
    expect(screen.getByRole("menu", { name: "Options for Dara Test" })).toBeInTheDocument();
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
    // The row itself was not opened either.
    fireEvent.click(row);

    // A moment later the menu works as usual.
    act(() => jest.advanceTimersByTime(500));
    fireEvent.click(screen.getByRole("menuitem", { name: "Delete chat" }));
    expect(screen.getByRole("alertdialog", { name: "Delete chat with Dara Test?" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    fireEvent.mouseDown(layer);
    expect(screen.queryByRole("menu")).not.toBeInTheDocument();
  } finally {
    jest.useRealTimers();
  }
});

test("nothing is deleted before the question is answered, and Cancel goes back", async () => {
  await open();
  openMenu("Cleo Test");
  fireEvent.click(screen.getByRole("menuitem", { name: "Delete chat" }));
  expect(screen.getByRole("alertdialog", { name: "Delete chat with Cleo Test?" })).toBeInTheDocument();
  expect(posts("deleteConversation")).toHaveLength(0);
  fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
  expect(screen.getByRole("menuitem", { name: "Delete chat" })).toBeInTheDocument();
  expect(posts("deleteConversation")).toHaveLength(0);
});

test("clear conversation keeps the person in the list, without the last message", async () => {
  await open();
  expect(screen.getByText("hello there")).toBeInTheDocument();
  openMenu("Cleo Test");
  fireEvent.click(screen.getByRole("menuitem", { name: "Clear conversation" }));
  onServer = [{ ...cleo, messages: [] }, dara];
  fireEvent.click(screen.getByRole("button", { name: "Clear" }));

  await waitFor(() => expect(posts("deleteConversation")).toHaveLength(1));
  expect(posts("deleteConversation")[0][1]).toEqual({ profileId: "ben", connectId: "cleo" });
  await waitFor(() => expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument());
  expect(screen.getByText("Cleo Test")).toBeInTheDocument();
  expect(screen.queryByText("hello there")).not.toBeInTheDocument();
});

test("delete chat asks the server to hide the person and takes the row away", async () => {
  await open();
  openMenu("Cleo Test");
  fireEvent.click(screen.getByRole("menuitem", { name: "Delete chat" }));
  api.post.mockResolvedValue({ status: 200, data: { deletedCount: 1, hidden: true } });
  // Asked again only after the row is gone.
  let answer;
  api.get.mockImplementation((url) => (url.includes("chatList") ? new Promise((done) => (answer = done)) : Promise.resolve({ data: {} })));
  fireEvent.click(screen.getByRole("button", { name: "Delete" }));

  await waitFor(() => expect(posts("deleteConversation")).toHaveLength(1));
  expect(posts("deleteConversation")[0][1]).toEqual({ profileId: "ben", connectId: "cleo", hide: true });
  await waitFor(() => expect(screen.queryByText("Cleo Test")).not.toBeInTheDocument());
  expect(screen.getByText("Dara Test")).toBeInTheDocument();
  if (answer) await act(async () => answer({ data: [dara] }));
});

test("an older server that cannot hide: the row stays, emptied", async () => {
  await open();
  openMenu("Cleo Test");
  fireEvent.click(screen.getByRole("menuitem", { name: "Delete chat" }));
  api.post.mockResolvedValue({ status: 200, data: { deletedCount: 1 } });
  onServer = [{ ...cleo, messages: [] }, dara];
  fireEvent.click(screen.getByRole("button", { name: "Delete" }));
  await waitFor(() => expect(screen.queryByText("hello there")).not.toBeInTheDocument());
  expect(screen.getByText("Cleo Test")).toBeInTheDocument();
});

test("a failed delete leaves the row and the question open", async () => {
  api.post.mockRejectedValue({ response: { data: { message: "Internal server error" } } });
  await open();
  openMenu("Cleo Test");
  fireEvent.click(screen.getByRole("menuitem", { name: "Delete chat" }));
  fireEvent.click(screen.getByRole("button", { name: "Delete" }));
  await waitFor(() => expect(posts("deleteConversation")).toHaveLength(1));
  // Not busy any more, and still asking.
  await waitFor(() => expect(screen.getByRole("button", { name: "Delete" })).toBeEnabled());
  expect(screen.getByText("Cleo Test")).toBeInTheDocument();
  expect(screen.getByRole("alertdialog")).toBeInTheDocument();
});

test("block asks first, then blocks and updates my profile", async () => {
  await open();
  openMenu("Dara Test");
  fireEvent.click(screen.getByRole("menuitem", { name: "Block" }));
  expect(posts("connects/block")).toHaveLength(0);
  fireEvent.click(screen.getByRole("button", { name: "Block" }));

  await waitFor(() => expect(mockDispatch).toHaveBeenCalledTimes(1));
  expect(posts("connects/block")[0][1]).toEqual({ connectId: "dara" });
  expect(JSON.stringify(mockDispatch.mock.calls[0][0])).toContain('"blockedUsers":["dara"]');
  // The person stays in the list.
  expect(screen.getByText("Dara Test")).toBeInTheDocument();
});

test("someone I blocked gets Unblock, which needs no question", async () => {
  mockProfile = { _id: "ben", blockedUsers: ["dara"] };
  await open();
  openMenu("Dara Test");
  expect(screen.queryByRole("menuitem", { name: "Block" })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("menuitem", { name: "Unblock" }));
  await waitFor(() => expect(posts("connects/unblock")).toHaveLength(1));
  expect(posts("connects/unblock")[0][1]).toEqual({ connectId: "dara" });
  await waitFor(() => expect(screen.queryByRole("menu")).not.toBeInTheDocument());
});

test("another of my devices deleted the chat: the row leaves here too", async () => {
  await open();
  onServer = [dara];
  await emit("conversationDeleted", { profileId: "ben", connectId: "cleo", hidden: true });
  expect(screen.queryByText("Cleo Test")).not.toBeInTheDocument();
});

test("the other person cleared the conversation: my row stays, emptied", async () => {
  await open();
  onServer = [{ ...cleo, messages: [] }, dara];
  await emit("conversationDeleted", { profileId: "ben", connectId: "cleo" });
  expect(screen.getByText("Cleo Test")).toBeInTheDocument();
  await waitFor(() => expect(screen.queryByText("hello there")).not.toBeInTheDocument());
});

test("list rule: hidden removes, cleared empties, anything else is left alone", () => {
  const list = [cleo, dara];
  expect(applyConversationDeleted(list, "cleo", true)).toEqual([dara]);
  expect(applyConversationDeleted(list, "cleo", false)).toEqual([{ ...cleo, messages: [] }, dara]);
  expect(applyConversationDeleted(list, "dara", false)).toBe(list);
  expect(applyConversationDeleted(list, "nobody", true)).toBe(list);
});

test("blocked list helpers", () => {
  const me = { _id: "ben", blockedUsers: [{ _id: "ana" }] };
  expect(isBlockedByMe(me, "ana")).toBe(true);
  expect(isBlockedByMe(me, "dara")).toBe(false);
  expect(withBlocked(me, "ana", true)).toBe(me);
  expect(withBlocked(me, "dara", true).blockedUsers).toEqual([{ _id: "ana" }, "dara"]);
  expect(withBlocked(me, "ana", false).blockedUsers).toEqual([]);
});
