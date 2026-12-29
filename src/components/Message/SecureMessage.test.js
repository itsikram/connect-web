import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import api from "../../api/api";
import { showErrorToast } from "../../utils/toastUtils";
import { copyText } from "../../utils/messageCopy";
import { requireDeviceUnlock } from "../../utils/deviceUnlock";
import { SecureMessageBubble, SecureMessageViewer, secureStateOf } from "./SecureMessage";

jest.mock("../../api/api", () => ({ __esModule: true, default: { post: jest.fn() } }));
jest.mock("../../utils/toastUtils", () => ({ showErrorToast: jest.fn() }));
jest.mock("../../utils/messageCopy", () => ({ copyText: jest.fn() }));
jest.mock("../../utils/deviceUnlock", () => ({ requireDeviceUnlock: jest.fn(() => Promise.resolve(true)) }));

const inOneHour = () => new Date(Date.now() + 3600 * 1000).toISOString();
const sealed = (extra = {}) => ({
  _id: "m1",
  messageType: "secure",
  message: "🔒 Secure message",
  secure: { state: "sealed", expiresAt: inOneHour() },
  ...extra,
});

afterEach(() => {
  jest.clearAllMocks();
  jest.useRealTimers();
});

describe("secureStateOf", () => {
  it("treats a sealed message past its expiry as expired", () => {
    const past = new Date(Date.now() - 1000).toISOString();
    expect(secureStateOf(sealed({ secure: { state: "sealed", expiresAt: past } }))).toBe("expired");
    expect(secureStateOf(sealed())).toBe("sealed");
    expect(secureStateOf(sealed({ secure: { openedAt: past } }))).toBe("opened");
  });
});

describe("SecureMessageBubble", () => {
  it("lets the receiver open it once and reports it as opened on close", async () => {
    api.post.mockResolvedValue({ data: { content: { text: "meet at 7", attachment: "" } } });
    const onStateChange = jest.fn();
    render(<SecureMessageBubble msg={sealed()} isMine={false} senderName="Rafi" onStateChange={onStateChange} />);

    fireEvent.click(screen.getByRole("button", { name: "Open secure message" }));
    expect(await screen.findByText("meet at 7")).toBeInTheDocument();
    expect(api.post).toHaveBeenCalledWith("/message/secure/open", { messageId: "m1" });
    // The content is only in the viewer; nothing was written back yet.
    expect(onStateChange).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Done" }));
    expect(screen.queryByText("meet at 7")).not.toBeInTheDocument();
    expect(api.post).toHaveBeenLastCalledWith("/message/secure/finish", { messageId: "m1" });
    expect(onStateChange).toHaveBeenCalledWith("m1", "opened", expect.any(String));
  });

  it("closes the viewer by itself when the timer runs out", async () => {
    jest.useFakeTimers();
    api.post.mockResolvedValue({ data: { content: { text: "short", attachment: "" } } });
    const onStateChange = jest.fn();
    render(<SecureMessageBubble msg={sealed()} isMine={false} onStateChange={onStateChange} />);

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Open secure message" }));
    });
    expect(screen.getByText("short")).toBeInTheDocument();
    act(() => {
      jest.advanceTimersByTime(61 * 1000);
    });
    expect(screen.queryByText("short")).not.toBeInTheDocument();
    expect(onStateChange).toHaveBeenCalledWith("m1", "opened", expect.any(String));
  });

  const openPopup = async (props) => {
    api.post.mockResolvedValueOnce({ data: { content: { text: "meet at 7", attachment: "" } } });
    render(<SecureMessageBubble msg={sealed()} isMine={false} {...props} />);
    fireEvent.click(screen.getByRole("button", { name: "Open secure message" }));
    await screen.findByText("meet at 7");
    api.post.mockClear();
  };

  it("keeps the message to see again later", async () => {
    const onStateChange = jest.fn();
    await openPopup({ onStateChange });
    api.post.mockResolvedValue({ data: { state: "sealed", expiresAt: "2027-01-01T00:00:00.000Z", kept: true } });

    fireEvent.click(screen.getByRole("button", { name: "See again later" }));
    await waitFor(() => expect(screen.queryByText("meet at 7")).not.toBeInTheDocument());
    // Not wiped, and not reported as opened.
    expect(api.post.mock.calls).toEqual([["/message/secure/keep", { messageId: "m1" }]]);
    expect(onStateChange.mock.calls).toEqual([["m1", "sealed", null, "2027-01-01T00:00:00.000Z"]]);
  });

  it("unlocks the message into an ordinary one", async () => {
    const onUnlocked = jest.fn();
    const onStateChange = jest.fn();
    await openPopup({ onUnlocked, onStateChange });
    const unlocked = { messageId: "m1", message: "meet at 7", messageType: "text" };
    api.post.mockResolvedValue({ data: unlocked });

    fireEvent.click(screen.getByRole("button", { name: /^Unlock/ }));
    await waitFor(() => expect(onUnlocked).toHaveBeenCalledWith(unlocked));
    expect(api.post.mock.calls).toEqual([["/message/secure/unlock", { messageId: "m1" }]]);
    expect(onStateChange).not.toHaveBeenCalled();
  });

  it("stays open with the reason when keeping fails", async () => {
    await openPopup();
    api.post.mockRejectedValue({ response: { data: { message: "This secure message has already vanished" } } });
    fireEvent.click(screen.getByRole("button", { name: "See again later" }));
    expect(await screen.findByText("This secure message has already vanished")).toBeInTheDocument();
    expect(screen.getByText("meet at 7")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "See again later" })).not.toBeDisabled();
  });

  it("does not wipe a message that is being kept while the popup is closed", async () => {
    const onStateChange = jest.fn();
    await openPopup({ onStateChange });
    let answer;
    api.post.mockReturnValueOnce(new Promise((resolve, reject) => { answer = { resolve, reject }; }));
    fireEvent.click(screen.getByRole("button", { name: "See again later" }));
    fireEvent.click(screen.getByRole("button", { name: "Done" }));
    expect(screen.queryByText("meet at 7")).not.toBeInTheDocument();
    expect(onStateChange).not.toHaveBeenCalled();
    // It fails after all: now the message vanishes like any other.
    api.post.mockResolvedValue({ data: {} });
    await act(async () => answer.reject(new Error("offline")));
    expect(onStateChange).toHaveBeenCalledWith("m1", "opened", expect.any(String));
    expect(api.post).toHaveBeenLastCalledWith("/message/secure/finish", { messageId: "m1" });
  });

  it("says when a message was kept", () => {
    const secure = { state: "sealed", expiresAt: inOneHour(), kept: true };
    const { rerender } = render(<SecureMessageBubble msg={sealed({ secure })} isMine />);
    expect(screen.getByText("Opened · kept to see again")).toBeInTheDocument();
    rerender(<SecureMessageBubble msg={sealed({ secure })} isMine={false} />);
    expect(screen.getByText(/^Kept to see again · Expires in/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Open secure message" })).toBeInTheDocument();
  });

  it("never offers the sender a way to open it", () => {
    render(<SecureMessageBubble msg={sealed()} isMine />);
    expect(screen.queryByRole("button", { name: "Open secure message" })).not.toBeInTheDocument();
    expect(screen.getByText(/Not opened yet/)).toBeInTheDocument();
  });

  it("shows opened and expired states without a View action", () => {
    const { rerender } = render(
      <SecureMessageBubble msg={sealed({ secure: { state: "opened" } })} isMine={false} />,
    );
    expect(screen.getByText(/this message has vanished/)).toBeInTheDocument();
    expect(screen.queryByText("View")).not.toBeInTheDocument();

    rerender(<SecureMessageBubble msg={sealed({ secure: { state: "expired" } })} isMine />);
    expect(screen.getByText("Expired before it was opened")).toBeInTheDocument();
  });

  it("syncs the state when the server says it was already opened", async () => {
    api.post.mockRejectedValue({ response: { status: 410, data: { message: "Already opened", state: "opened" } } });
    const onStateChange = jest.fn();
    render(<SecureMessageBubble msg={sealed()} isMine={false} onStateChange={onStateChange} />);

    fireEvent.click(screen.getByRole("button", { name: "Open secure message" }));
    await waitFor(() => expect(onStateChange).toHaveBeenCalledWith("m1", "opened", null));
    expect(showErrorToast).toHaveBeenCalledWith("Already opened");
  });

  it("asks for the device lock first and stays sealed when it is cancelled", async () => {
    requireDeviceUnlock.mockRejectedValueOnce(Object.assign(new Error("Device unlock was cancelled"), { code: "cancelled" }));
    render(<SecureMessageBubble msg={sealed()} isMine={false} />);

    fireEvent.click(screen.getByRole("button", { name: "Open secure message" }));
    await waitFor(() => expect(requireDeviceUnlock).toHaveBeenCalled());
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Open secure message" })).not.toBeDisabled(),
    );
    expect(api.post).not.toHaveBeenCalled();
    expect(showErrorToast).not.toHaveBeenCalled();
  });

  it("explains a failed device check without opening the message", async () => {
    requireDeviceUnlock.mockRejectedValueOnce(Object.assign(new Error("Your device didn't confirm it was you"), { code: "failed" }));
    render(<SecureMessageBubble msg={sealed()} isMine={false} />);

    fireEvent.click(screen.getByRole("button", { name: "Open secure message" }));
    await waitFor(() => expect(showErrorToast).toHaveBeenCalledWith("Your device didn't confirm it was you"));
    expect(api.post).not.toHaveBeenCalled();
  });
});

describe("SecureMessageViewer", () => {
  const after = (seconds) => act(() => { jest.advanceTimersByTime(seconds * 1000); });
  const setVisible = (visible) => {
    Object.defineProperty(document, "visibilityState", { value: visible ? "visible" : "hidden", configurable: true });
    document.hasFocus = () => visible;
    act(() => { document.dispatchEvent(new Event("visibilitychange")); });
  };
  const open = (content) => {
    const onClose = jest.fn();
    render(<SecureMessageViewer content={content} senderName="Rafi" onClose={onClose} />);
    return onClose;
  };

  beforeEach(() => jest.useFakeTimers());
  afterEach(() => {
    delete document.visibilityState;
    delete document.hasFocus;
  });

  it("stays open as long as the message takes to read", () => {
    const short = open({ text: "ok", attachment: "" });
    after(4.5);
    expect(short).not.toHaveBeenCalled();
    after(0.6);
    expect(short).toHaveBeenCalledTimes(1);

    // 300 words: 2:03, where the old rule stopped at one minute.
    const long = open({ text: Array(300).fill("word").join(" "), attachment: "" });
    after(120);
    expect(long).not.toHaveBeenCalled();
    after(4);
    expect(long).toHaveBeenCalledTimes(1);
  });

  it("counts only the time the message is on screen", () => {
    const onClose = open({ text: "ok", attachment: "" });
    after(2);
    setVisible(false);
    expect(screen.getByText("Paused while hidden")).toBeInTheDocument();
    after(30);
    expect(onClose).not.toHaveBeenCalled();
    setVisible(true);
    expect(screen.getByText("Press and hold to pause")).toBeInTheDocument();
    after(2.4);
    expect(onClose).not.toHaveBeenCalled();
    after(1);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["finger", "touchStart", "touchEnd"],
    ["mouse", "mouseDown", "mouseUp"],
  ])("stops the time while it is held with a %s", (_name, down, up) => {
    const onClose = open({ text: "ok", attachment: "" });
    after(2);
    fireEvent[down](screen.getByText("ok"));
    expect(screen.getByText("Paused")).toBeInTheDocument();
    after(60);
    expect(onClose).not.toHaveBeenCalled();
    // Let go anywhere on the page.
    fireEvent[up](window);
    expect(screen.queryByText("Paused")).not.toBeInTheDocument();
    after(2.4);
    expect(onClose).not.toHaveBeenCalled();
    after(1);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("does not take a press on a button for holding", () => {
    open({ text: "ok", attachment: "" });
    fireEvent.mouseDown(screen.getByRole("button", { name: "Done" }));
    expect(screen.queryByText("Paused")).not.toBeInTheDocument();
  });

  it("copies the text", async () => {
    copyText.mockResolvedValue(true);
    open({ text: "code 4711", attachment: "" });
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Copy text" })); });
    expect(copyText).toHaveBeenCalledWith("code 4711");
    expect(screen.getByText("Copied")).toBeInTheDocument();
    after(3.1);
    expect(screen.queryByText("Copied")).not.toBeInTheDocument();
  });

  it("has no copy button for a photo without text", () => {
    open({ text: "", attachment: "https://x.test/p.jpg" });
    expect(screen.queryByRole("button", { name: "Copy text" })).not.toBeInTheDocument();
  });

  it("vanishes when it is left hidden for a minute", () => {
    const onClose = open({ text: "word ".repeat(300), attachment: "" });
    setVisible(false);
    after(59);
    expect(onClose).not.toHaveBeenCalled();
    after(2);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("starts the time when the photo has loaded, and offers to retry", () => {
    const onClose = open({ text: "", attachment: "https://x.test/p.jpg" });
    after(25);
    expect(screen.getByText("Time starts when the photo loads")).toBeInTheDocument();
    fireEvent.error(screen.getByAltText("Secure attachment"));
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    fireEvent.load(screen.getByAltText("Secure attachment"));
    after(17);
    expect(onClose).not.toHaveBeenCalled();
    after(2);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("gives up on a photo that never loads instead of staying open", () => {
    const onClose = open({ text: "", attachment: "https://x.test/p.jpg" });
    after(31);
    expect(screen.getByRole("button", { name: "Try again" })).toBeInTheDocument();
    after(19);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("keeps clicks and the keyboard inside the popup", () => {
    const behind = jest.fn();
    render(
      <div onClick={behind}>
        <SecureMessageViewer content={{ text: "hi", attachment: "" }} onClose={() => {}} />
      </div>,
    );
    fireEvent.click(screen.getByText("hi"));
    expect(behind).not.toHaveBeenCalled();
    fireEvent.keyDown(window, { key: "Tab" });
    expect(screen.getByRole("button", { name: "Copy text" })).toHaveFocus();
    fireEvent.keyDown(window, { key: "Tab" });
    expect(screen.getByRole("button", { name: "Done" })).toHaveFocus();
    fireEvent.keyDown(window, { key: "Tab" });
    expect(screen.getByRole("button", { name: "Copy text" })).toHaveFocus();
  });
});
