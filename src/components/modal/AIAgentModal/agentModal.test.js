import React from "react";
import { render, screen, fireEvent, act, waitFor, within } from "@testing-library/react";
import { Provider } from "react-redux";
import { configureStore } from "@reduxjs/toolkit";
import { MemoryRouter } from "react-router-dom";

jest.mock("./ConnectResultCard", () => () => null);
jest.mock("./VideoResultCard", () => () => null);
jest.mock("./AgentSettingsPanel", () => () => null);
jest.mock("../../../contexts/AuthContext", () => {
  const ReactLib = require("react");
  return { AuthContext: ReactLib.createContext(null) };
});
jest.mock("../../../api/api", () => ({
  __esModule: true,
  default: { get: () => Promise.resolve({ data: [] }), post: () => Promise.resolve({}), put: () => Promise.resolve({}) },
}));
jest.mock("./agentActions", () => ({
  executeAction: jest.fn(),
  getActionMeta: (action) => ({ label: action }),
  searchConnectUsers: jest.fn(async () => []),
}));
// jsdom has no media playback; the chime is not under test here.
jest.mock("./listenCue", () => ({
  preloadListenCue: jest.fn(),
  playListenCue: jest.fn(() => Promise.resolve()),
  stopListenCue: jest.fn(),
}));
jest.mock("../../../services/aiChatService", () => ({
  fetchLatestAIChat: async () => null,
  saveAIChat: async () => null,
  deleteAIChat: async () => null,
}));
jest.mock("../../../services/llmClient", () => ({
  completeChat: async () => "",
  streamChat: jest.fn(),
  fetchAiProviderStatus: async () => null,
  warmupCursorProvider: () => {},
  extractGeminiText: () => "",
  isGeminiQuotaError: () => false,
}));
const mockTranscribeStart = jest.fn(async () => true);
const mockTranscribeStop = jest.fn();
jest.mock("../../../hooks/useComposerLiveTranscribe", () => () => ({
  listening: false,
  supported: true,
  start: (...args) => mockTranscribeStart(...args),
  stop: (...args) => mockTranscribeStop(...args),
}));
jest.mock("../../../services/aiAgentSettings", () => {
  const actual = jest.requireActual("../../../services/aiAgentSettings");
  return { ...actual, hasConfiguredApiKey: () => true, getAvailableProviders: () => ["gemini", "openai"] };
});

const { streamChat } = require("../../../services/llmClient");
const { executeAction, searchConnectUsers } = require("./agentActions");
const AIAgentModal = require("./AIAgentModal").default;
const { markCallActive, markCallIdle } = require("../../../utils/callSession");
const { playListenCue } = require("./listenCue");

const renderAgent = (props = {}) => {
  const store = configureStore({
    reducer: {
      profile: () => ({ _id: "me", connects: [] }),
      setting: () => ({ language: "eng" }),
    },
  });
  return render(
    <Provider store={store}>
      <MemoryRouter>
        <AIAgentModal isOpen onClose={jest.fn()} {...props} />
      </MemoryRouter>
    </Provider>,
  );
};

beforeAll(() => {
  window.HTMLElement.prototype.scrollIntoView = jest.fn();
});

beforeEach(() => {
  window.localStorage.clear();
  mockTranscribeStart.mockReset();
  mockTranscribeStart.mockImplementation(async () => true);
  mockTranscribeStop.mockReset();
  searchConnectUsers.mockReset();
  searchConnectUsers.mockImplementation(async () => []);
  // CRA's resetMocks clears factory implementations before every test.
  playListenCue.mockImplementation(() => Promise.resolve());
  executeAction.mockReset();
  executeAction.mockImplementation(async ({ action }) => ({
    success: true,
    message: `${action} done`,
  }));
  streamChat.mockReset();
});

describe("web AI Agent matches the Connect app", () => {
  it("opens in Auto mode with the app's header, provider chip and start screen", async () => {
    renderAgent();
    expect(await screen.findByText("Connect AI")).toBeInTheDocument();
    expect(screen.getByText("Auto-runs actions")).toBeInTheDocument();
    expect(screen.getByRole("switch", { name: "Auto-run actions on" })).toBeInTheDocument();
    expect(screen.getByText("What can I do for you?")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Select AI provider" }));
    expect(screen.getByRole("menuitemradio", { name: /Gemini/ })).toBeInTheDocument();
    expect(screen.getByRole("menuitemradio", { name: /OpenAI/ })).toBeInTheDocument();
  });

  it("shows the compact pill when minimized", async () => {
    const { container } = renderAgent();
    fireEvent.click(await screen.findByRole("button", { name: "Minimize AI Agent" }));
    const pill = within(container.querySelector(".xa-mini"));
    expect(pill.getByText("AI Agent")).toBeInTheDocument();
    expect(pill.getByText("Tap to open")).toBeInTheDocument();
    expect(pill.getByRole("button", { name: "Voice input" })).toBeInTheDocument();
    expect(pill.getByRole("button", { name: "Turn speaking on" })).toBeInTheDocument();
    // The app's pill has no close button: open the agent to close it.
    expect(pill.queryByRole("button", { name: "Close AI Agent" })).toBeNull();
  });

  it("puts planned actions in the Run tray in Ask mode", async () => {
    streamChat.mockImplementation(async ({ onDelta }) => {
      const text =
        '{"type":"action","message":"Adding it.","actions":[{"id":"a1","action":"CREATE_TASK","status":"pending","parameters":{"text":"buy milk"}}]}';
      onDelta?.(text);
      return text;
    });
    renderAgent();
    fireEvent.click(await screen.findByRole("switch", { name: "Auto-run actions on" }));
    expect(screen.getByText("Asks before acting")).toBeInTheDocument();
    const input = screen.getByPlaceholderText("Ask anything or tell me what to do…");
    fireEvent.change(input, { target: { value: "remind me that I need milk soon" } });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Send" }));
    });
    expect(await screen.findByText("Ready to run")).toBeInTheDocument();
    expect(screen.getByText("Create task")).toBeInTheDocument();
    expect(executeAction).not.toHaveBeenCalled();
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Run Create task" }));
    });
    await waitFor(() =>
      expect(executeAction).toHaveBeenCalledWith(
        expect.objectContaining({ action: "CREATE_TASK", searchQuery: "buy milk" }),
      ),
    );
    expect(screen.queryByText("Ready to run")).toBeNull();
  });
});

// The voice tests wait through real retry delays; leave room on a busy machine.
jest.setTimeout(20000);

describe("web AI Agent does not get in the way of other features", () => {
  afterEach(() => {
    markCallIdle("audio");
    markCallIdle("video");
    delete window.SpeechRecognition;
    document.body.className = "";
    document.documentElement.className = "";
  });

  it("locks page scroll with its own class and leaves other dialogs' lock alone", async () => {
    // react-modal (ModalContainer) reference-counts this class.
    document.body.classList.add("app-modal-open");
    const { unmount } = renderAgent();
    await screen.findByText("Connect AI");
    expect(document.body).toHaveClass("ai-agent-open");
    expect(document.documentElement).toHaveClass("ai-agent-open-html");
    fireEvent.click(screen.getByRole("button", { name: "Minimize AI Agent" }));
    expect(document.body).not.toHaveClass("ai-agent-open");
    expect(document.body).toHaveClass("app-modal-open");
    unmount();
    expect(document.body).not.toHaveClass("ai-agent-open");
    expect(document.documentElement).not.toHaveClass("ai-agent-open-html");
    expect(document.body).toHaveClass("app-modal-open");
  });

  it("ends hands-free talk when a call starts", async () => {
    window.SpeechRecognition = function SpeechRecognition() {};
    renderAgent();
    fireEvent.click(
      await screen.findByRole("button", { name: "Start hands-free voice commands" }),
    );
    expect(await screen.findByText("Hands-free voice mode")).toBeInTheDocument();
    act(() => {
      markCallActive("audio", "test-channel");
    });
    await waitFor(() => expect(screen.queryByText("Hands-free voice mode")).toBeNull());
    expect(screen.getByText("Auto-runs actions")).toBeInTheDocument();
    expect(mockTranscribeStop).toHaveBeenCalled();
  });

  it("refuses to open the microphone during a call", async () => {
    window.SpeechRecognition = function SpeechRecognition() {};
    markCallActive("video", "test-channel");
    renderAgent();
    fireEvent.click(
      await screen.findByRole("button", { name: "Start hands-free voice commands" }),
    );
    expect(
      await screen.findByText(/You're in a call, so voice talk is paused/),
    ).toBeInTheDocument();
    expect(screen.queryByText("Hands-free voice mode")).toBeNull();
    expect(mockTranscribeStart).not.toHaveBeenCalled();
  });

  it("opens with an explanation when voice start is requested but unsupported", async () => {
    // jsdom: no SpeechRecognition and no getUserMedia.
    renderAgent({ autoStartVoice: true, voiceStartRequest: 1 });
    expect(
      await screen.findByText(/Voice input isn't available in this browser/),
    ).toBeInTheDocument();
    // Expanded, not left as a silent minimized pill.
    await waitFor(() =>
      expect(screen.queryByRole("button", { name: "Restore AI Agent" })).toBeNull(),
    );
    expect(screen.queryByText("Hands-free voice mode")).toBeNull();
  });

  it("stops hands-free talk after repeated microphone failures", async () => {
    window.SpeechRecognition = function SpeechRecognition() {};
    mockTranscribeStart.mockImplementation(async () => false);
    renderAgent();
    fireEvent.click(
      await screen.findByRole("button", { name: "Start hands-free voice commands" }),
    );
    expect(
      await screen.findByText(/I couldn't start listening/, {}, { timeout: 12000 }),
    ).toBeInTheDocument();
    expect(screen.queryByText("Hands-free voice mode")).toBeNull();
    expect(mockTranscribeStart).toHaveBeenCalledTimes(3);
  });

  it("releases the microphone when the tab is hidden", async () => {
    window.SpeechRecognition = function SpeechRecognition() {};
    renderAgent();
    fireEvent.click(
      await screen.findByRole("button", { name: "Start hands-free voice commands" }),
    );
    expect(await screen.findByText("Hands-free voice mode")).toBeInTheDocument();
    mockTranscribeStop.mockClear();
    const visibility = jest
      .spyOn(document, "visibilityState", "get")
      .mockReturnValue("hidden");
    try {
      act(() => {
        document.dispatchEvent(new Event("visibilitychange"));
      });
      await waitFor(() => expect(screen.queryByText("Hands-free voice mode")).toBeNull());
      expect(mockTranscribeStop).toHaveBeenCalled();
    } finally {
      visibility.mockRestore();
    }
  });

  it("does not run an action whose lookup finishes after the agent closed", async () => {
    let finishLookup;
    searchConnectUsers.mockImplementation(
      () =>
        new Promise((resolve) => {
          finishLookup = resolve;
        }),
    );
    const { unmount } = renderAgent();
    const input = await screen.findByPlaceholderText("Ask anything or tell me what to do…");
    fireEvent.change(input, { target: { value: "open Rahim's profile" } });
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    await waitFor(() => expect(searchConnectUsers).toHaveBeenCalled());
    unmount();
    await act(async () => {
      finishLookup([{ _id: "u1", fullName: "Rahim" }]);
    });
    expect(executeAction).not.toHaveBeenCalled();
  });
});
