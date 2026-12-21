import React from "react";
import { MemoryRouter, Route, Routes, useLocation, useNavigate } from "react-router-dom";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import SharedMediaPhone from "./SharedMediaPhone";
import api from "../../api/api";
import { savePhoto } from "../../utils/savePhoto";
import { saveDriveChatFile } from "../../utils/privateChatFiles";

jest.mock("../../api/api", () => ({ __esModule: true, default: { get: jest.fn() } }));
jest.mock("../../utils/savePhoto", () => ({ savePhoto: jest.fn(async () => {}) }));
jest.mock("../../utils/privateChatFiles", () => ({
  ...jest.requireActual("../../utils/privateChatFiles"),
  saveDriveChatFile: jest.fn(async () => {}),
}));

const now = new Date().toISOString();
const photo = (id, senderId, message = "") => ({
  _id: id, senderId, message, attachment: `https://x.com/${id}.png`, timestamp: now,
});
const MESSAGES = [
  photo("p1", "ana"),
  photo("p2", "me", "Our trip to the river"),
  { _id: "v1", senderId: "ana", attachment: "https://x.com/v.m4a", messageType: "audio", timestamp: now },
  { _id: "f1", senderId: "me", attachment: "https://x.com/Bill.pdf", timestamp: now },
  { _id: "d1", senderId: "ana", attachment: `drive-chat:${"a".repeat(32)}:file`, timestamp: now },
  { _id: "l1", senderId: "ana", message: "https://www.youtube.com/watch?v=1", timestamp: now },
];

// The chat, with the button that opens the screen the way the real one does
const Chat = () => {
  const location = useLocation();
  const navigate = useNavigate();
  return (
    <>
      <button type="button" onClick={() => navigate(location.pathname, { state: { sharedMedia: true } })}>open</button>
      <button type="button" onClick={() => navigate(-1)}>phone back</button>
      {location.state?.sharedMedia && <SharedMediaPhone connectId="ana" connectName="Ana Rahman" myId="me" />}
    </>
  );
};

const open = async (messages = MESSAGES) => {
  if (messages instanceof Error) api.get.mockRejectedValue(messages);
  else api.get.mockResolvedValue({ data: messages });
  render(
    <MemoryRouter initialEntries={["/message", "/message/ana"]}>
      <Routes>
        <Route path="/message" element={<p>All chats</p>} />
        <Route path="/message/ana" element={<Chat />} />
      </Routes>
    </MemoryRouter>,
  );
  fireEvent.click(screen.getByText("open"));
  await waitFor(() => expect(screen.queryByRole("status")).toBeNull());
};
const tab = (name) => screen.getByRole("tab", { name });
const touch = (x, y) => ({ clientX: x, clientY: y });

beforeEach(() => {
  jest.clearAllMocks();
  window.innerWidth = 390;
  jest.spyOn(console, "error").mockImplementation(() => {});
  jest.spyOn(window.HTMLMediaElement.prototype, "play").mockImplementation(() => Promise.resolve());
  jest.spyOn(window.HTMLMediaElement.prototype, "pause").mockImplementation(() => {});
});
afterEach(() => jest.restoreAllMocks());

test("opens on the photos, says how many there are of each, and asks for fresh data", async () => {
  await open();
  expect(screen.getByRole("heading", { name: "Shared media" })).toBeInTheDocument();
  expect(screen.getByText("You and Ana Rahman")).toBeInTheDocument();
  expect(tab(/Photos/)).toHaveAttribute("aria-selected", "true");
  expect(["Photos", "Files", "Links"].map((name) => tab(new RegExp(name)).textContent)).toEqual(["Photos2", "Files3", "Links1"]);
  expect(screen.getByRole("heading", { name: "This month" })).toBeInTheDocument();
  expect(screen.getAllByRole("button", { name: /^Photo · (Ana|You) ·/ })).toHaveLength(2);
  expect(api.get).toHaveBeenCalledWith("message/media/", { params: { profileId: "ana", all: 1 }, skipGetCache: true });
});

test("the phone's back button closes the photo first, then the screen, and stays in the chat", async () => {
  await open();
  fireEvent.click(screen.getAllByRole("button", { name: /^Photo ·/ })[1]);
  const viewer = screen.getByRole("dialog", { name: "Photo viewer" });
  expect(within(viewer).getByText("2 / 2")).toBeInTheDocument();
  expect(within(viewer).getByText(/^You · /)).toBeInTheDocument();

  fireEvent.click(screen.getByText("phone back"));
  expect(screen.queryByRole("dialog", { name: "Photo viewer" })).toBeNull();
  expect(screen.getByRole("heading", { name: "Shared media" })).toBeInTheDocument();

  fireEvent.click(screen.getByText("phone back"));
  expect(screen.queryByRole("heading", { name: "Shared media" })).toBeNull();
  expect(screen.queryByText("All chats")).toBeNull();
});

test("saves the photo that is open, and says when that failed", async () => {
  await open();
  fireEvent.click(screen.getAllByRole("button", { name: /^Photo ·/ })[0]);
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Save photo" })); });
  expect(savePhoto).toHaveBeenCalledWith("https://x.com/p1.png");
  savePhoto.mockRejectedValueOnce(new Error("offline"));
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Save photo" })); });
  expect(screen.getByRole("button", { name: "Not saved. Try again" })).toBeInTheDocument();
});

test("shows files with their type and sender, and links with their site", async () => {
  await open();
  fireEvent.click(tab(/Files/));
  const pdf = screen.getByRole("link", { name: /Bill\.pdf/ });
  expect(pdf).toHaveAttribute("href", "https://x.com/Bill.pdf");
  expect(pdf).toHaveTextContent(/PDF · You ·/);
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: /Drive file/ })); });
  expect(saveDriveChatFile).toHaveBeenCalledWith(MESSAGES[4].attachment);

  fireEvent.click(tab(/Links/));
  expect(screen.getByRole("link", { name: /youtube\.com/ })).toHaveTextContent(/watch\?v=1/);
});

test("plays a voice message in the list and stops it when another tab opens", async () => {
  await open();
  fireEvent.click(tab(/Files/));
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: /^Play Voice message/ })); });
  const audio = document.querySelector(".smp audio");
  expect(audio.src).toBe("https://x.com/v.m4a");
  fireEvent.playing(audio);
  expect(screen.getByRole("button", { name: /^Pause Voice message/ })).toBeInTheDocument();
  window.HTMLMediaElement.prototype.pause.mockClear();
  fireEvent.click(tab(/Links/));
  expect(window.HTMLMediaElement.prototype.pause).toHaveBeenCalled();
});

test("search counts in every tab and points to where the match is", async () => {
  await open();
  fireEvent.click(tab(/Links/));
  fireEvent.change(screen.getByRole("textbox", { name: "Search shared media" }), { target: { value: "river" } });
  expect(screen.getByText("No links match “river”.")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "See 1 photo" }));
  expect(screen.getAllByRole("button", { name: /^Photo ·/ })).toHaveLength(1);
  fireEvent.click(screen.getByRole("button", { name: "Clear search" }));
  expect(screen.getAllByRole("button", { name: /^Photo ·/ })).toHaveLength(2);
});

test("an empty chat says so in plain words and has nothing dead to press", async () => {
  await open([]);
  expect(screen.getByRole("heading", { name: "No photos yet" })).toBeInTheDocument();
  expect(screen.getByText("Photos you and Ana send each other will show up here.")).toBeInTheDocument();
  expect(screen.queryByText(/See \d/)).toBeNull();
  expect(screen.queryByText(/Export|Clear/)).toBeNull();
});

test("a failed load can be tried again", async () => {
  await open(new Error("offline"));
  expect(screen.getByRole("heading", { name: "Couldn’t load shared media" })).toBeInTheDocument();
  api.get.mockResolvedValue({ data: MESSAGES });
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Try again" })); });
  expect(tab(/Photos/)).toHaveTextContent("Photos2");
});

test("swiping sideways changes the tab, but not from the screen's edge", async () => {
  await open();
  const list = screen.getByRole("tabpanel");
  const swipe = (from, to) => {
    fireEvent.touchStart(list, { touches: [touch(from, 300)] });
    fireEvent.touchEnd(list, { touches: [], changedTouches: [touch(to, 310)] });
  };
  swipe(300, 100);
  expect(tab(/Files/)).toHaveAttribute("aria-selected", "true");
  swipe(8, 260);
  expect(tab(/Files/)).toHaveAttribute("aria-selected", "true");
  swipe(100, 300);
  expect(tab(/Photos/)).toHaveAttribute("aria-selected", "true");
});
