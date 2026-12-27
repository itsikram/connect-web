import React from "react";
import { act, render, screen } from "@testing-library/react";
import socket from "../../common/socket";
import ScreenShareRequests from "./ScreenShareRequests";
import { SCREEN_SHARE_EVENTS, consumeExpectedScreenShareCall } from "../../rtc/screenShare";

const mockListeners = {};
jest.mock("../../common/socket", () => ({
  __esModule: true,
  default: {
    on: (name, fn) => { mockListeners[name] = fn; },
    off: () => {},
    emit: jest.fn(),
  },
}));
jest.mock("../../rtc/shareScreenWith", () => ({ shareScreenWith: jest.fn() }));
jest.mock("../../utils/toastUtils", () => ({ showInfoToast: jest.fn(), showSuccessToast: jest.fn() }));

const ask = (peerId, peerName) =>
  act(() => { window.dispatchEvent(new CustomEvent(SCREEN_SHARE_EVENTS.REQUEST, { detail: { peerId, peerName } })); });
const answer = (from, status) => act(() => { mockListeners["screen-share-request-response"]({ from, status }); });

test("only the person I asked has their next call answered for me", () => {
  render(<ScreenShareRequests myId="me" />);
  answer("stranger", "accepted");
  expect(consumeExpectedScreenShareCall("stranger")).toBe(false);

  ask("friend", "Nila");
  expect(socket.emit).toHaveBeenCalledWith("screen-share-request", expect.objectContaining({ to: "friend" }));
  expect(screen.getByText(/Waiting for/)).toBeTruthy();
  answer("friend", "accepted");
  expect(consumeExpectedScreenShareCall("friend")).toBe(true);
  // A second "accepted" does not open the door again.
  answer("friend", "accepted");
  expect(consumeExpectedScreenShareCall("friend")).toBe(false);
});
