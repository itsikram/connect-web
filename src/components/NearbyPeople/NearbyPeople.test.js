import React from "react";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { Provider } from "react-redux";
import { configureStore } from "@reduxjs/toolkit";
import settingReducer from "../../services/reducers/setttingReducer";
import { loadSettings } from "../../services/actions/settingsActions";
import api from "../../api/api";
import socket from "../../common/socket";
import { markCallActive, markCallIdle } from "../../utils/callSession";
import { INTRO_DELAY_MS, REPORT_EVERY_MS } from "../../nearby/nearbyPeople";
import NearbyPeople from "./NearbyPeople";

jest.mock("../../api/api", () => ({ __esModule: true, default: { post: jest.fn(), get: jest.fn() } }));
jest.mock("../../common/socket", () => {
  const handlers = {};
  return {
    __esModule: true,
    default: {
      handlers,
      on: jest.fn((event, handler) => { handlers[event] = handler; }),
      off: jest.fn((event) => { delete handlers[event]; }),
      emit: jest.fn(),
    },
  };
});
jest.mock("../../utils/toastUtils", () => ({
  showErrorToast: jest.fn(),
  showInfoToast: jest.fn(),
  showSuccessToast: jest.fn(),
}));
const mockNavigate = jest.fn();
jest.mock("react-router-dom", () => ({ useNavigate: () => mockNavigate }), { virtual: true });
jest.mock("../RelationshipPickerModal", () => ({ open, onSubmit, onClose }) =>
  open ? (
    <div data-testid="picker">
      <button type="button" onClick={() => onSubmit(["Friend"])}>Pick friend</button>
      <button type="button" onClick={onClose}>Cancel picker</button>
    </div>
  ) : null,
);

const RAFI = { _id: "p2", fullName: "Rafi Ahmed", username: "rafi", profilePic: "", bio: "Tea first", isVerified: false, mutualConnects: 2 };
const HERE = { coords: { latitude: 23.8103, longitude: 90.4125, accuracy: 18 } };

let permission;
let getCurrentPosition;
let hereReply;

const open = (nearbyPeople) => {
  const store = configureStore({ reducer: { setting: settingReducer }, middleware: (d) => d({ serializableCheck: false }) });
  store.dispatch(loadSettings({ nearbyPeople }));
  const view = render(<Provider store={store}><NearbyPeople myId="me" /></Provider>);
  return { store, ...view };
};
const flush = () => act(async () => { await Promise.resolve(); await Promise.resolve(); await Promise.resolve(); });
const posts = (url) => api.post.mock.calls.filter((call) => call[0] === url);

beforeEach(() => {
  jest.useFakeTimers();
  window.localStorage.clear();
  mockNavigate.mockClear();
  // CRA resets mock implementations between tests.
  Object.keys(socket.handlers).forEach((key) => delete socket.handlers[key]);
  socket.on.mockImplementation((event, handler) => { socket.handlers[event] = handler; });
  socket.off.mockImplementation((event) => { delete socket.handlers[event]; });
  permission = "granted";
  hereReply = { mode: "on", person: null };
  getCurrentPosition = jest.fn((success) => success(HERE));
  Object.defineProperty(navigator, "geolocation", { configurable: true, value: { getCurrentPosition } });
  Object.defineProperty(navigator, "permissions", {
    configurable: true,
    value: { query: jest.fn(async () => ({ state: permission })) },
  });
  api.get.mockReset();
  api.get.mockImplementation(async () => ({ data: { mode: "ask" } }));
  api.post.mockReset();
  api.post.mockImplementation(async (url, body) => {
    if (url === "/nearby/here") return { data: hereReply };
    if (url === "/setting/update") return { data: { nearbyPeople: body.nearbyPeople ? "on" : "off" } };
    return { data: { ok: true } };
  });
});

afterEach(() => {
  markCallIdle("audio");
  jest.useRealTimers();
});

it("off: reads no location, listens to nothing, shows nothing", async () => {
  open("off");
  await flush();
  act(() => { jest.advanceTimersByTime(INTRO_DELAY_MS + REPORT_EVERY_MS); });
  await flush();
  expect(getCurrentPosition).not.toHaveBeenCalled();
  expect(socket.on).not.toHaveBeenCalled();
  expect(api.post).not.toHaveBeenCalled();
  expect(screen.queryByRole("dialog")).toBeNull();
});

it("on: reports where the browser is and shows the person the server answers with", async () => {
  hereReply = { mode: "on", person: RAFI };
  open("on");
  await flush();
  expect(posts("/nearby/here")).toEqual([["/nearby/here", { lat: 23.8103, lon: 90.4125, acc: 18 }]]);
  expect(await screen.findByText("Rafi Ahmed")).toBeInTheDocument();
  expect(screen.getByText("2 connects in common")).toBeInTheDocument();
  expect(screen.getByText(/near you/i)).toBeInTheDocument();
  // Confirmed, so the server never sends this person again.
  expect(posts("/nearby/seen")).toEqual([["/nearby/seen", { profileId: "p2" }]]);
});

it("on: keeps reporting every few minutes, and not while the answer is unchanged more often", async () => {
  open("on");
  await flush();
  expect(posts("/nearby/here")).toHaveLength(1);
  act(() => { jest.advanceTimersByTime(REPORT_EVERY_MS); });
  await flush();
  expect(posts("/nearby/here")).toHaveLength(2);
});

it("on, but the browser would have to ask for the location: stays quiet", async () => {
  permission = "prompt";
  open("on");
  await flush();
  expect(getCurrentPosition).not.toHaveBeenCalled();
  expect(posts("/nearby/here")).toHaveLength(0);
});

it("a person announced over the socket pops up once", async () => {
  open("on");
  await flush();
  act(() => socket.handlers["nearby:person"]({ person: RAFI }));
  expect(screen.getByText("Rafi Ahmed")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Close" }));
  expect(screen.queryByText("Rafi Ahmed")).toBeNull();
  act(() => socket.handlers["nearby:person"]({ person: RAFI }));
  expect(screen.queryByText("Rafi Ahmed")).toBeNull();
  expect(posts("/nearby/seen")).toHaveLength(1);
});

it("during a call nothing pops up, and it is not counted as shown", async () => {
  open("on");
  await flush();
  markCallActive("audio", "c1");
  act(() => socket.handlers["nearby:person"]({ person: RAFI }));
  expect(screen.queryByText("Rafi Ahmed")).toBeNull();
  expect(posts("/nearby/seen")).toHaveLength(0);
  markCallIdle("audio");
  act(() => socket.handlers["nearby:person"]({ person: RAFI }));
  expect(screen.getByText("Rafi Ahmed")).toBeInTheDocument();
});

it("View profile opens the profile and closes the card", async () => {
  open("on");
  await flush();
  act(() => socket.handlers["nearby:person"]({ person: RAFI }));
  fireEvent.click(screen.getByRole("button", { name: "View profile" }));
  expect(mockNavigate).toHaveBeenCalledWith("/rafi/");
  expect(screen.queryByText("Rafi Ahmed")).toBeNull();
});

it("Connect asks for the relationship and sends the request", async () => {
  open("on");
  await flush();
  act(() => socket.handlers["nearby:person"]({ person: RAFI }));
  fireEvent.click(screen.getByRole("button", { name: /^connect$/i }));
  fireEvent.click(screen.getByText("Pick friend"));
  await flush();
  expect(posts("/connects/sendRequest/")).toEqual([
    ["/connects/sendRequest/", { profile: "p2", relationTypes: ["Friend"] }],
  ]);
  expect(screen.queryByTestId("picker")).toBeNull();
  expect(screen.queryByText("Rafi Ahmed")).toBeNull();
});

it("never chosen: sends nothing, then asks once the person has settled in", async () => {
  open("ask");
  await flush();
  expect(getCurrentPosition).not.toHaveBeenCalled();
  expect(api.post).not.toHaveBeenCalled();
  expect(screen.queryByRole("dialog")).toBeNull();
  act(() => { jest.advanceTimersByTime(INTRO_DELAY_MS); });
  await flush();
  expect(screen.getByText("Meet people near you")).toBeInTheDocument();
  expect(getCurrentPosition).not.toHaveBeenCalled();
});

it("Turn on asks the browser for the location, saves the choice and starts reporting", async () => {
  const { store } = open("ask");
  act(() => { jest.advanceTimersByTime(INTRO_DELAY_MS); });
  await flush();
  fireEvent.click(screen.getByRole("button", { name: "Turn on" }));
  await flush();
  await flush();
  expect(posts("/setting/update")).toEqual([["/setting/update", { nearbyPeople: true }]]);
  expect(store.getState().setting.nearbyPeople).toBe("on");
  expect(screen.queryByText("Meet people near you")).toBeNull();
  await waitFor(() => expect(posts("/nearby/here")).toHaveLength(1));
});

it("No thanks saves the choice and nothing is ever sent", async () => {
  const { store } = open("ask");
  act(() => { jest.advanceTimersByTime(INTRO_DELAY_MS); });
  await flush();
  fireEvent.click(screen.getByRole("button", { name: "No thanks" }));
  await flush();
  expect(posts("/setting/update")).toEqual([["/setting/update", { nearbyPeople: false }]]);
  expect(store.getState().setting.nearbyPeople).toBe("off");
  expect(getCurrentPosition).not.toHaveBeenCalled();
  expect(posts("/nearby/here")).toHaveLength(0);
});

it("closing the question without an answer does not save, and it is not asked again right away", async () => {
  const first = open("ask");
  act(() => { jest.advanceTimersByTime(INTRO_DELAY_MS); });
  await flush();
  fireEvent.click(screen.getByRole("button", { name: "Close" }));
  expect(api.post).not.toHaveBeenCalled();
  first.unmount();
  open("ask");
  act(() => { jest.advanceTimersByTime(INTRO_DELAY_MS); });
  await flush();
  expect(screen.queryByText("Meet people near you")).toBeNull();
});

it("the question is not shown when the choice was made on another device meanwhile", async () => {
  api.get.mockImplementation(async () => ({ data: { mode: "off" } }));
  open("ask");
  act(() => { jest.advanceTimersByTime(INTRO_DELAY_MS); });
  await flush();
  expect(screen.queryByText("Meet people near you")).toBeNull();
});

describe("with the notifications banner in the same spot", () => {
  let banner;
  const showBanner = (top) => {
    banner = document.createElement("div");
    banner.className = "enable-push-banner";
    banner.getBoundingClientRect = () => ({ top, bottom: top + 80, height: 80, left: 0, right: 400, width: 400 });
    document.body.appendChild(banner);
  };
  afterEach(() => banner?.remove());

  it("the question waits until that banner is gone", async () => {
    showBanner(600);
    open("ask");
    act(() => { jest.advanceTimersByTime(INTRO_DELAY_MS); });
    await flush();
    expect(screen.queryByText("Meet people near you")).toBeNull();
    expect(api.get).not.toHaveBeenCalled();
    banner.remove();
    act(() => { jest.advanceTimersByTime(15000); });
    await flush();
    expect(screen.getByText("Meet people near you")).toBeInTheDocument();
  });

  it("a person's card sits above that banner, and drops back when it goes", async () => {
    showBanner(window.innerHeight - 96);
    hereReply = { mode: "on", person: RAFI };
    open("on");
    await flush();
    expect(await screen.findByText("Rafi Ahmed")).toBeInTheDocument();
    const layer = document.querySelector(".nearby-layer");
    expect(layer.style.bottom).toBe("106px");
    banner.remove();
    act(() => { jest.advanceTimersByTime(600); });
    expect(layer.style.bottom).toBe("");
  });
});
