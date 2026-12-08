import React from "react";
import { Provider } from "react-redux";
import { createStore } from "redux";
import { act, fireEvent, render, screen } from "@testing-library/react";
import ConnectSoundSettings from "./ConnectSoundSettings";
import api from "../../api/api";
import audioPreloader from "../../utils/audioPreloader";

jest.mock("../../api/api", () => ({
  __esModule: true,
  default: { post: jest.fn(async (url, body) => ({ status: 200, data: body })) },
}));

const makeStore = () =>
  createStore((state = {
    profile: { _id: "me" },
    setting: { ringtone: 2, connectChatSettings: { c1: { themeId: "love" } } },
  }, action) => (action.type === "LOAD_SETTINGS"
    ? { ...state, setting: { ...state.setting, ...action.payload } }
    : state));

const fakeAudio = () => ({
  play: jest.fn(() => Promise.resolve()),
  pause: jest.fn(),
  addEventListener: jest.fn(),
  currentTime: 0,
});

describe("ConnectSoundSettings", () => {
  beforeEach(() => {
    jest.useFakeTimers();
    window.localStorage.clear();
    api.post.mockClear();
    jest.spyOn(audioPreloader, "getRingtone").mockImplementation(fakeAudio);
    jest.spyOn(audioPreloader, "getAudio").mockImplementation(fakeAudio);
  });
  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  test("shows both pickers with defaults selected and saves a choice for this connection only", async () => {
    render(
      <Provider store={makeStore()}>
        <ConnectSoundSettings connectId="c1" connectName="Rafi Ahmed" />
      </Provider>,
    );

    expect(screen.getByText("Sounds for Rafi")).toBeInTheDocument();
    const myDefault = screen.getByRole("radio", { name: /My default/ });
    expect(myDefault).toHaveAttribute("aria-checked", "true");
    // Account default ringtone (id 2) is named under "My default".
    expect(myDefault).toHaveTextContent("Phone ringtone bells");
    expect(screen.getByRole("radio", { name: "Connect default" })).toHaveAttribute(
      "aria-checked",
      "true",
    );

    fireEvent.click(screen.getByRole("radio", { name: "Telephone Ringtone 2" }));
    fireEvent.click(screen.getByRole("radio", { name: "Chime" }));
    expect(screen.getByRole("radio", { name: "Telephone Ringtone 2" })).toHaveAttribute(
      "aria-checked",
      "true",
    );
    expect(screen.getByRole("radio", { name: "Chime" })).toHaveAttribute("aria-checked", "true");
    expect(audioPreloader.getRingtone).toHaveBeenCalledWith(4);
    expect(audioPreloader.getAudio).toHaveBeenCalledWith("/assets/audio/notify-chime.wav");

    await act(async () => {
      jest.advanceTimersByTime(400);
    });
    expect(api.post).toHaveBeenCalled();
    const [url, body] = api.post.mock.calls[api.post.mock.calls.length - 1];
    expect(url).toBe("setting/update");
    expect(body.connectChatSettings.c1).toMatchObject({
      themeId: "love",
      ringtone: 4,
      notificationSound: "chime",
    });
  });

  test("Silent and back to default", async () => {
    render(
      <Provider store={makeStore()}>
        <ConnectSoundSettings connectId="c1" connectName="Rafi" />
      </Provider>,
    );
    fireEvent.click(screen.getByRole("radio", { name: "Silent" }));
    expect(screen.getByRole("radio", { name: "Silent" })).toHaveAttribute("aria-checked", "true");
    fireEvent.click(screen.getByRole("radio", { name: "Connect default" }));
    await act(async () => {
      jest.advanceTimersByTime(400);
    });
    const body = api.post.mock.calls[api.post.mock.calls.length - 1][1];
    expect(body.connectChatSettings.c1.notificationSound).toBeNull();
  });
});
