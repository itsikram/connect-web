import React from "react";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import MessageList from "./MessageList";
import api from "../../api/api";
import { invalidateCachedResource } from "../../utils/requestCache";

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
jest.mock("react-redux", () => ({
  useDispatch: () => () => {},
  useSelector: (pick) => pick({ profile: { _id: "ben" }, message: [] }),
}));

const row = (id, name, extra = {}) => ({ person: { _id: id, fullName: name }, messages: [], isOnline: false, ...extra });
const cleo = row("cleo", "Cleo Test");
const ana = row("ana", "Ana Test", { request: { kind: "received", at: new Date().toISOString() } });
const emit = (event, data) => act(async () => (mockHandlers[event] || []).forEach((fn) => fn(data)));
let onServer;

beforeEach(async () => {
  invalidateCachedResource("chatList:ben");
  localStorage.clear();
  api.get.mockClear();
  onServer = [cleo];
  api.get.mockImplementation(async (url) => ({ data: url.includes("chatList") ? onServer : {} }));
  api.post.mockResolvedValue({ data: { myProfile: { connects: ["ana"] } } });
});
const open = async () => {
  render(<MemoryRouter><MessageList /></MemoryRouter>);
  await screen.findByText("Cleo Test");
};
const chatListCalls = () => api.get.mock.calls.filter(([url]) => url.includes("chatList"));

test("someone who asks to connect appears at once, before the list has loaded again", async () => {
  await open();
  const loads = chatListCalls().length;
  let answer;
  api.get.mockImplementation((url) => (url.includes("chatList") ? new Promise((done) => (answer = done)) : Promise.resolve({ data: {} })));
  await emit("connectRelationshipUpdate", { actorId: "ana", targetId: "ben", status: "incoming", contact: ana });
  expect(screen.getByText("Ana Test")).toBeInTheDocument();
  expect(screen.getByText("Wants to connect")).toBeInTheDocument();
  // And it is asked again, past every cache.
  expect(chatListCalls().length).toBe(loads + 1);
  expect(chatListCalls().at(-1)[1]).toMatchObject({ params: { requests: 1 }, skipGetCache: true });
  await act(async () => answer({ data: [ana, cleo] }));
  expect(screen.getAllByText("Ana Test")).toHaveLength(1);
});

test("a stored list is painted, but never instead of loading the current one", async () => {
  localStorage.setItem("contactsData_ben", JSON.stringify([cleo]));
  localStorage.setItem("chatList:ben", JSON.stringify({ timestamp: Date.now() - 10000, data: [cleo] }));
  onServer = [ana, cleo];
  await open();
  expect(await screen.findByText("Ana Test")).toBeInTheDocument();
});

test("a slower, older answer does not take the new person away", async () => {
  const answers = [];
  api.get.mockImplementation((url) => (url.includes("chatList") ? new Promise((done) => answers.push(done)) : Promise.resolve({ data: {} })));
  render(<MemoryRouter><MessageList /></MemoryRouter>);
  await waitFor(() => expect(answers.length).toBe(1));
  await emit("connectRelationshipUpdate", { actorId: "ana", targetId: "ben", status: "incoming", contact: ana });
  await waitFor(() => expect(answers.length).toBe(2));
  await act(async () => answers[1]({ data: [ana, cleo] }));
  await act(async () => answers[0]({ data: [cleo] }));
  expect(screen.getByText("Ana Test")).toBeInTheDocument();
});

test("Accept and Delete answer the request from the list", async () => {
  onServer = [ana, cleo];
  await open();
  onServer = [row("ana", "Ana Test"), cleo];
  fireEvent.click(await screen.findByLabelText("Accept Ana Test"));
  await waitFor(() => expect(screen.queryByLabelText("Accept Ana Test")).toBeNull());
  expect(api.post).toHaveBeenCalledWith("/connects/reqAccept", { profile: "ana" });
  expect(screen.getByText("Ana Test")).toBeInTheDocument();

  onServer = [cleo];
  await emit("connectRelationshipUpdate", { actorId: "ana", targetId: "ben", status: "none" });
  expect(screen.queryByText("Ana Test")).toBeNull();
});

test("the list loads again when the connection is back", async () => {
  await open();
  onServer = [ana, cleo];
  await emit("connect");
  expect(await screen.findByText("Ana Test")).toBeInTheDocument();
});
