import React from "react";
import { act, fireEvent, render, renderHook, screen as rtl } from "@testing-library/react";
import useScreenShare from "./useScreenShare";
import CallScreen from "../components/CallScreen/CallScreen";
import {
  SCREEN_SHARE_UID_BASE,
  findScreenShareCallWith,
  isScreenShareUid,
  screenShareUidFor,
  setPendingShare,
} from "../rtc/screenShare";

const mockClient = {
  on: jest.fn(),
  join: jest.fn(async () => 1),
  publish: jest.fn(async () => {}),
  unpublish: jest.fn(async () => {}),
  leave: jest.fn(async () => {}),
  removeAllListeners: jest.fn(),
  subscribe: jest.fn(async (user, kind) => {
    if (kind === "video") user.videoTrack = { play: jest.fn() };
  }),
};
jest.mock("../rtc/agoraInit", () => ({
  __esModule: true,
  default: {
    createClient: () => mockClient,
    createCustomVideoTrack: jest.fn(() => ({ close: jest.fn() })),
  },
}));
jest.mock("../api/agora", () => ({
  fetchAgoraToken: jest.fn(async () => ({ appId: "app", token: "tok" })),
}));
jest.mock("../common/socket", () => ({ __esModule: true, default: { emit: jest.fn() } }));
jest.mock("../utils/toastUtils", () => ({
  showErrorToast: jest.fn(),
  showInfoToast: jest.fn(),
  showSuccessToast: jest.fn(),
}));

const socket = require("../common/socket").default;
const { fetchAgoraToken } = require("../api/agora");
const { showErrorToast } = require("../utils/toastUtils");

const makeStream = () => {
  const track = new EventTarget();
  track.readyState = "live";
  track.stop = jest.fn();
  track.kind = "video";
  return { track, stream: { getVideoTracks: () => [track], getTracks: () => [track] } };
};

const flush = () => act(async () => { await new Promise((r) => setTimeout(r, 0)); });

// CRA's Jest config resets mock implementations before every test.
beforeEach(() => {
  mockClient.on.mockImplementation(() => {});
  mockClient.join.mockImplementation(async () => 1);
  mockClient.publish.mockImplementation(async () => {});
  mockClient.unpublish.mockImplementation(async () => {});
  mockClient.leave.mockImplementation(async () => {});
  mockClient.subscribe.mockImplementation(async (user, kind) => {
    if (kind === "video") user.videoTrack = { play: jest.fn() };
  });
  fetchAgoraToken.mockImplementation(async () => ({ appId: "app", token: "tok" }));
  require("../rtc/agoraInit").default.createCustomVideoTrack.mockImplementation(() => ({ close: jest.fn() }));
});

test("screen uids are recognised and never collide with camera uids", () => {
  expect(screenShareUidFor(123)).toBe(SCREEN_SHARE_UID_BASE + 123);
  expect(isScreenShareUid(screenShareUidFor(2 ** 31))).toBe(true);
  expect(isScreenShareUid(2 ** 31 - 1)).toBe(false);
});

test("share picked while ringing is published once joined; native Stop bar ends it", async () => {
  const { track, stream } = makeStream();
  navigator.mediaDevices = { getDisplayMedia: jest.fn(async () => stream) };
  const { result } = renderHook(() =>
    useScreenShare({ kind: "audio", myUid: 42, peerId: "peer1", channelName: "chan" }),
  );
  // The call is offered to the chat menu / request popup.
  expect(findScreenShareCallWith("peer1")).toBeTruthy();

  act(() => result.current.startSharing());
  expect(navigator.mediaDevices.getDisplayMedia).toHaveBeenCalledTimes(1);
  await flush();
  expect(result.current.starting).toBe(true);
  expect(mockClient.join).not.toHaveBeenCalled();

  act(() => result.current.setJoined(true));
  await flush();
  expect(fetchAgoraToken).toHaveBeenCalledWith("chan", SCREEN_SHARE_UID_BASE + 42);
  expect(mockClient.join).toHaveBeenCalledWith("app", "chan", "tok", SCREEN_SHARE_UID_BASE + 42);
  expect(mockClient.publish).toHaveBeenCalled();
  expect(result.current.sharing).toBe(true);
  expect(socket.emit).toHaveBeenCalledWith("screen-share-state", { to: "peer1", channelName: "chan", sharing: true });

  // Browser's "Stop sharing" bar.
  await act(async () => { track.dispatchEvent(new Event("ended")); });
  await flush();
  expect(result.current.sharing).toBe(false);
  expect(mockClient.leave).toHaveBeenCalled();
  expect(socket.emit).toHaveBeenCalledWith("screen-share-state", { to: "peer1", channelName: "chan", sharing: false });
});

test("cancelling the picker goes back to idle quietly", async () => {
  navigator.mediaDevices = {
    getDisplayMedia: jest.fn(async () => {
      const e = new Error("denied");
      e.name = "NotAllowedError";
      throw e;
    }),
  };
  const { result } = renderHook(() =>
    useScreenShare({ kind: "video", myUid: 7, peerId: "p", channelName: "c" }),
  );
  act(() => result.current.setJoined(true));
  act(() => result.current.startSharing());
  await flush();
  expect(result.current.localState).toBe("idle");
  expect(showErrorToast).not.toHaveBeenCalled();
  expect(mockClient.join).not.toHaveBeenCalled();
});

test("a screen chosen before the call existed is taken by the call", async () => {
  const { stream } = makeStream();
  setPendingShare("peer9", stream);
  const { result } = renderHook(() =>
    useScreenShare({ kind: "audio", myUid: 1, peerId: "peer9", channelName: "c9" }),
  );
  await flush();
  expect(result.current.starting).toBe(true);
  act(() => result.current.setJoined(true));
  await flush();
  expect(result.current.sharing).toBe(true);
});

test("remote screen shows on stage; its leaving only clears it; my own is ignored", async () => {
  const { result } = renderHook(() =>
    useScreenShare({ kind: "video", myUid: 5, peerId: "p", channelName: "c" }),
  );
  const el = document.createElement("div");
  result.current.remoteScreenRef.current = el;
  const peerScreen = { uid: screenShareUidFor(99), hasVideo: true };
  expect(result.current.isScreenUser(peerScreen)).toBe(true);
  expect(result.current.isScreenUser({ uid: 99 })).toBe(false);
  await act(async () => { await result.current.handleRemotePublished(mockClient, peerScreen, "video"); });
  expect(peerScreen.videoTrack.play).toHaveBeenCalledWith(el, { fit: "contain" });
  expect(result.current.remoteScreenOn).toBe(true);
  act(() => result.current.handleRemoteLeft(peerScreen));
  expect(result.current.remoteScreenOn).toBe(false);

  mockClient.subscribe.mockClear();
  await act(async () => {
    await result.current.handleRemotePublished(mockClient, { uid: screenShareUidFor(5), hasVideo: true }, "video");
  });
  expect(mockClient.subscribe).not.toHaveBeenCalled();
});

test("call screen: sharing banner with Stop, screen menu, remote screen stage", () => {
  const onToggle = jest.fn();
  const onRequest = jest.fn();
  const ref = React.createRef();
  const { rerender } = render(
    <CallScreen
      open
      type="audio"
      phase="connected"
      name="Rafi"
      statusText="00:10"
      remoteScreenRef={ref}
      remoteScreenOn
      screenShareSupported
      screenSharing
      onToggleScreenShare={onToggle}
      onRequestScreenShare={onRequest}
      onEnd={() => {}}
    />,
  );
  expect(rtl.getByText("You are sharing your screen")).toBeInTheDocument();
  fireEvent.click(rtl.getByText("Stop"));
  expect(onToggle).toHaveBeenCalledTimes(1);
  expect(document.querySelector(".cs-root.has-remote-screen")).toBeTruthy();
  expect(ref.current.style.visibility).toBe("visible");

  fireEvent.click(rtl.getByLabelText("Screen sharing"));
  expect(rtl.getByText("Stop sharing")).toBeInTheDocument();
  fireEvent.click(rtl.getByText("Request screen share"));
  expect(onRequest).toHaveBeenCalledTimes(1);

  rerender(
    <CallScreen
      open
      type="audio"
      phase="connected"
      name="Rafi"
      statusText="00:10"
      remoteScreenRef={ref}
      screenShareSupported={false}
      onToggleScreenShare={onToggle}
      onRequestScreenShare={onRequest}
      onEnd={() => {}}
    />,
  );
  expect(rtl.queryByText("You are sharing your screen")).toBeNull();
  fireEvent.click(rtl.getByLabelText("Screen sharing"));
  expect(rtl.getByText("Not available on this device")).toBeInTheDocument();
});
