import React from "react";
import { render, screen, fireEvent, act, waitFor } from "@testing-library/react";
import { Provider } from "react-redux";
import { configureStore } from "@reduxjs/toolkit";
import { MemoryRouter } from "react-router-dom";

// What the agent does with a request, from the sentence to the action.

jest.mock("./ConnectResultCard", () => ({ connect, onAction }) => (
  <button type="button" onClick={() => onAction?.(connect)}>
    {`Pick ${connect.fullName}`}
  </button>
));
jest.mock("./VideoResultCard", () => () => null);
jest.mock("./AgentSettingsPanel", () => () => null);
jest.mock("../../../contexts/AuthContext", () => {
  const ReactLib = require("react");
  return { AuthContext: ReactLib.createContext(null) };
});
jest.mock("../../../api/api", () => ({
  __esModule: true,
  default: {
    get: () => Promise.resolve({ data: null }),
    post: () => Promise.resolve({}),
    put: () => Promise.resolve({}),
  },
}));
jest.mock("./agentActions", () => ({
  executeAction: jest.fn(),
  getActionMeta: (action) => ({ label: action }),
  searchConnectUsers: jest.fn(async () => []),
}));
jest.mock("./listenCue", () => ({
  preloadListenCue: jest.fn(),
  playListenCue: jest.fn(() => Promise.resolve()),
  stopListenCue: jest.fn(),
}));
jest.mock("../../../services/aiChatService", () => ({
  fetchLatestAIChat: jest.fn(),
  saveAIChat: jest.fn(),
  deleteAIChat: async () => null,
}));
jest.mock("../../../services/llmClient", () => ({
  completeChat: jest.fn(),
  streamChat: jest.fn(),
  fetchAiProviderStatus: async () => null,
  warmupCursorProvider: () => {},
  extractGeminiText: () => "",
  isGeminiQuotaError: () => false,
}));
jest.mock("../../../hooks/useComposerLiveTranscribe", () => () => ({
  listening: false,
  supported: true,
  start: async () => true,
  stop: () => {},
}));
jest.mock("../../../services/aiAgentSettings", () => {
  const actual = jest.requireActual("../../../services/aiAgentSettings");
  return { ...actual, hasConfiguredApiKey: () => true, getAvailableProviders: () => ["gemini"] };
});

const { streamChat } = require("../../../services/llmClient");
const { executeAction, searchConnectUsers } = require("./agentActions");
const { fetchLatestAIChat, saveAIChat } = require("../../../services/aiChatService");
const { setWalkieActive } = require("../../../walkie/walkieSession");
const AIAgentModal = require("./AIAgentModal").default;

jest.setTimeout(30000);

const CONNECTS = [
  { _id: "u1", fullName: "Rahim Uddin", username: "rahim22" },
  { _id: "u2", fullName: "Rahima Khatun" },
  { _id: "u3", fullName: "Karim Ahmed" },
  { _id: "u4", fullName: "Karim Hossain" },
  { _id: "u5", fullName: "Tanvir Hasan" },
];

const renderAgent = (props = {}) => {
  const store = configureStore({
    reducer: {
      profile: () => ({ _id: "me", fullName: "Test User", connects: CONNECTS }),
      setting: () => ({ language: "eng" }),
    },
    middleware: (getDefault) => getDefault({ serializableCheck: false, immutableCheck: false }),
  });
  return render(
    <Provider store={store}>
      <MemoryRouter>
        <AIAgentModal isOpen onClose={jest.fn()} {...props} />
      </MemoryRouter>
    </Provider>,
  );
};

const plan = (message, actions = [], type = actions.length ? "action" : "response") =>
  JSON.stringify({ type, message, actions });

const aiAnswers = (...answers) => {
  const queue = [...answers];
  streamChat.mockImplementation(async ({ onDelta }) => {
    const next = queue.length > 1 ? queue.shift() : queue[0];
    if (next instanceof Error) throw next;
    onDelta?.(next);
    return next;
  });
};

const say = async (text) => {
  const input = await screen.findByPlaceholderText("Ask anything or tell me what to do…");
  fireEvent.change(input, { target: { value: text } });
  fireEvent.click(screen.getByRole("button", { name: "Send" }));
  // Sent: the box is empty again.
  await waitFor(() => expect(input).toHaveValue(""));
};

const ran = () => executeAction.mock.calls.map(([args]) => args);

beforeAll(() => {
  window.HTMLElement.prototype.scrollIntoView = jest.fn();
});

beforeEach(() => {
  window.localStorage.clear();
  searchConnectUsers.mockReset();
  searchConnectUsers.mockImplementation(async () => []);
  fetchLatestAIChat.mockReset();
  fetchLatestAIChat.mockImplementation(async () => null);
  saveAIChat.mockReset();
  saveAIChat.mockImplementation(async () => null);
  executeAction.mockReset();
  executeAction.mockImplementation(async ({ action }) => ({
    success: true,
    message: `${action} done`,
  }));
  streamChat.mockReset();
});

describe("clear commands run at once, without the AI", () => {
  it("opens a page", async () => {
    renderAgent();
    await say("open settings");
    await waitFor(() => expect(ran()).toHaveLength(1));
    expect(ran()[0]).toMatchObject({ action: "NAVIGATE", targetRoute: "/settings" });
    expect(streamChat).not.toHaveBeenCalled();
  });

  it("calls the one person with that name, in Bangla too", async () => {
    renderAgent();
    await say("তানভীরকে কল দাও");
    await waitFor(() => expect(ran()).toHaveLength(1));
    expect(ran()[0]).toMatchObject({ action: "AUDIO_CALL", connect: { _id: "u5" } });
    await say("video call Rahim");
    await waitFor(() => expect(ran()).toHaveLength(2));
    expect(ran()[1]).toMatchObject({ action: "VIDEO_CALL", connect: { _id: "u1" } });
    expect(streamChat).not.toHaveBeenCalled();
  });
});

describe("the AI's plan", () => {
  it.each([
    "how do I delete a post?",
    "translate good morning to Bangla",
    "tell me about photosynthesis",
    "what are the health benefits of mango",
  ])("only answers %j", async (question) => {
    aiAnswers(plan("Here is the answer."));
    renderAgent();
    await say(question);
    expect(await screen.findByText("Here is the answer.")).toBeInTheDocument();
    expect(executeAction).not.toHaveBeenCalled();
  });

  it("asks before contacting someone whose name only resembles the one said", async () => {
    aiAnswers(plan("Calling.", [{ action: "START_AUDIO_CALL", parameters: { userName: "Tanver" } }]));
    renderAgent();
    await say("please phone my colleague Tanver from the office");
    expect(await screen.findByText(/Did you mean Tanvir Hasan\?/)).toBeInTheDocument();
    expect(executeAction).not.toHaveBeenCalled();
    await say("yes");
    await waitFor(() => expect(ran()).toHaveLength(1));
    expect(ran()[0]).toMatchObject({ action: "AUDIO_CALL", connect: { _id: "u5" } });
  });

  it("trusts the name over a wrong id", async () => {
    aiAnswers(
      plan("Calling Rahim.", [
        { action: "START_AUDIO_CALL", parameters: { userName: "Rahim", userId: "u3" } },
      ]),
    );
    renderAgent();
    await say("I need to speak with Rahim, ring him up");
    await waitFor(() => expect(ran()).toHaveLength(1));
    expect(ran()[0]).toMatchObject({ connect: { _id: "u1" } });
  });

  it("finds a person the AI gave only by id", async () => {
    aiAnswers(plan("Calling.", [{ action: "START_AUDIO_CALL", parameters: { userId: "u5" } }]));
    renderAgent();
    await say("I need to speak with my old friend from school, ring him up");
    await waitFor(() => expect(ran()).toHaveLength(1));
    expect(ran()[0]).toMatchObject({ action: "AUDIO_CALL", connect: { _id: "u5" } });
  });

  it("offers the people when several share a name", async () => {
    aiAnswers(
      plan("Sending it.", [
        { action: "SEND_MESSAGE", parameters: { userName: "Karim", message: "I'm late" } },
        { action: "navigate_notes" },
      ]),
    );
    renderAgent();
    await say("tell Karim I'm late and open my notes after that");
    fireEvent.click(await screen.findByText("Pick Karim Hossain"));
    // The second request still runs once the first is answered.
    await waitFor(() => expect(ran()).toHaveLength(2));
    expect(ran()[0]).toMatchObject({
      action: "SEND_MESSAGE_TO_USER",
      messageText: "I'm late",
      connect: { _id: "u4" },
    });
    expect(ran()[1]).toMatchObject({ action: "NAVIGATE", targetRoute: "/notes" });
  });

  it("passes the relationship on to the action", async () => {
    aiAnswers(
      plan("Saving it.", [
        {
          action: "SET_RELATIONSHIP",
          parameters: { userName: "Rahim", relationTypes: ["Sibling"], mode: "set" },
        },
      ]),
    );
    renderAgent();
    await say("set Rahim as my brother");
    await waitFor(() => expect(ran()).toHaveLength(1));
    expect(ran()[0]).toMatchObject({
      action: "SET_RELATIONSHIP",
      connect: { _id: "u1" },
      params: { relationTypes: ["Sibling"], mode: "set" },
    });
  });

  it("confirms what cannot be undone, and only once", async () => {
    aiAnswers(
      plan("Okay.", [
        { action: "BLOCK_USER", parameters: { userName: "Rahim" } },
        { action: "CREATE_TASK", parameters: { text: "buy milk" } },
      ]),
    );
    renderAgent();
    await say("block Rahim and add a task to buy milk");
    const yes = await screen.findByRole("button", { name: "Yes" });
    // The harmless one did not wait.
    expect(ran().map(({ action }) => action)).toEqual(["CREATE_TASK"]);
    expect(screen.getByText(/Rahim Uddin.*Should I do it\?/)).toBeInTheDocument();
    fireEvent.click(yes);
    fireEvent.click(yes);
    await waitFor(() => expect(ran()).toHaveLength(2));
    expect(ran()[1]).toMatchObject({ action: "BLOCK", connect: { _id: "u1" } });
    expect(screen.queryByRole("button", { name: "Yes" })).toBeNull();
  });

  it("never shows or runs a plan that was cut off", async () => {
    aiAnswers('{"type":"action","actions":[{"action":"SEND_MESSAGE","parameters":{"userName":"Rahim","mess');
    renderAgent();
    await say("let Rahim know about the meeting tomorrow");
    expect(await screen.findByText(/I couldn't finish that/)).toBeInTheDocument();
    expect(screen.queryByText(/SEND_MESSAGE/)).toBeNull();
    expect(executeAction).not.toHaveBeenCalled();
  });

  it("uses the next message as the answer to its question", async () => {
    aiAnswers(plan("What should it say?", [{ action: "CREATE_NOTE", parameters: {} }]));
    renderAgent();
    await say("write a note for me");
    expect(await screen.findByText("What should it say?")).toBeInTheDocument();
    await say("buy milk and call Rahim");
    await waitFor(() => expect(ran()).toHaveLength(1));
    expect(ran()[0]).toMatchObject({
      action: "CREATE_NOTE",
      searchQuery: "buy milk and call Rahim",
    });
    expect(streamChat).toHaveBeenCalledTimes(1);
  });
});

describe("sessions", () => {
  /** Everything the AI was sent with request number `call`. */
  const sent = (call) =>
    streamChat.mock.calls[call][0].messages.map((item) => item.content).join(" | ");

  it("keeps the conversation for a follow-up and leaves it behind for a new topic", async () => {
    aiAnswers(
      plan("Rainbows form when sunlight bends inside raindrops."),
      plan("Each colour bends by a different amount."),
      plan("Roses are red."),
    );
    renderAgent();
    await say("Explain how rainbows are formed");
    expect(await screen.findByText(/sunlight bends inside raindrops/)).toBeInTheDocument();
    await say("Why do they have seven colours?");
    expect(await screen.findByText(/bends by a different amount/)).toBeInTheDocument();
    expect(sent(1)).toContain("rainbows");
    expect(screen.queryByText("New topic")).not.toBeInTheDocument();

    await say("Write a short poem about my mother");
    expect(await screen.findByText("Roses are red.")).toBeInTheDocument();
    expect(sent(2)).toContain("poem about my mother");
    expect(sent(2)).not.toMatch(/rainbow|colour/i);
    expect(screen.getByText("New topic")).toBeInTheDocument();
    // The earlier chat is still on screen.
    expect(screen.getByText("Explain how rainbows are formed")).toBeInTheDocument();
  });

  it("starts over when asked, without asking the AI", async () => {
    aiAnswers(plan("Rainbows form when sunlight bends inside raindrops."), plan("Because it scatters."));
    renderAgent();
    await say("Explain how rainbows are formed");
    expect(await screen.findByText(/sunlight bends inside raindrops/)).toBeInTheDocument();
    await say("new topic");
    expect(await screen.findByText(/starting fresh/)).toBeInTheDocument();
    expect(streamChat).toHaveBeenCalledTimes(1);
    // What follows knows nothing of the rainbows, even a follow-up.
    await say("And why is that so?");
    expect(await screen.findByText("Because it scatters.")).toBeInTheDocument();
    expect(sent(1)).not.toMatch(/rainbow/i);
  });

  it("an app command does not end the conversation", async () => {
    aiAnswers(
      plan("Rainbows form when sunlight bends inside raindrops."),
      plan("Each colour bends by a different amount."),
    );
    renderAgent();
    await say("Explain how rainbows are formed");
    expect(await screen.findByText(/sunlight bends inside raindrops/)).toBeInTheDocument();
    await say("open messages");
    await waitFor(() => expect(ran()).toHaveLength(1));
    await say("Why do they have seven colours?");
    expect(await screen.findByText(/bends by a different amount/)).toBeInTheDocument();
    expect(sent(1)).toContain("rainbows");
    expect(screen.queryByText("New topic")).not.toBeInTheDocument();
  });
});

describe("when the AI cannot be reached", () => {
  it("still runs a clear command and explains anything else", async () => {
    aiAnswers(new Error("The AI service is busy."));
    renderAgent();
    await say("create task buy milk");
    await waitFor(() => expect(ran()).toHaveLength(1));
    expect(ran()[0]).toMatchObject({ action: "CREATE_TASK" });
    await say("what are the health benefits of mango");
    expect(await screen.findByText("The AI service is busy.")).toBeInTheDocument();
    expect(ran()).toHaveLength(1);
  });
});

describe("the saved chat", () => {
  it("keeps a message sent while the old chat is still loading", async () => {
    let loaded;
    fetchLatestAIChat.mockImplementation(
      () =>
        new Promise((resolve) => {
          loaded = resolve;
        }),
    );
    aiAnswers(plan("New answer."));
    renderAgent();
    await say("tell me something new");
    await screen.findByText("New answer.");
    await act(async () => {
      loaded({
        messages: [
          { id: 11, type: "user", content: "old question" },
          { id: 12, type: "agent", content: "old answer", confirmPrompt: true, actions: [{ label: "Yes" }] },
        ],
      });
    });
    const texts = ["old question", "old answer", "tell me something new", "New answer."].map(
      (text) => screen.getByText(text),
    );
    for (let i = 1; i < texts.length; i += 1) {
      expect(
        // eslint-disable-next-line no-bitwise
        texts[i - 1].compareDocumentPosition(texts[i]) & Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();
    }
    // An old confirmation has no working buttons, so none are shown.
    expect(screen.queryByRole("button", { name: "Yes" })).toBeNull();
    // Saving works again after loading.
    await waitFor(() => expect(saveAIChat).toHaveBeenCalled(), { timeout: 5000 });
  });
});

describe("the walkie-talkie", () => {
  afterEach(() => {
    act(() => setWalkieActive(false));
    delete window.SpeechRecognition;
  });

  it("pauses hands-free listening while it is open", async () => {
    window.SpeechRecognition = function SpeechRecognition() {};
    renderAgent();
    fireEvent.click(
      await screen.findByRole("button", { name: "Start hands-free voice commands" }),
    );
    expect(await screen.findByText("Hands-free voice mode")).toBeInTheDocument();
    act(() => setWalkieActive(true));
    await waitFor(() => expect(screen.queryByText("Hands-free voice mode")).toBeNull());
    fireEvent.click(screen.getByRole("button", { name: "Start hands-free voice commands" }));
    expect(await screen.findByText(/The walkie-talkie is open/)).toBeInTheDocument();
    expect(screen.queryByText("Hands-free voice mode")).toBeNull();
  });
});
