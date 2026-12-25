/**
 * @jest-environment jsdom
 */

const {
  saveAgentSettings,
  resetAgentSettings,
  getResolvedAgentSettings,
  getAvailableProviders,
  applyPlatformAiDefaults,
} = require("./aiAgentSettings");

afterEach(() => {
  resetAgentSettings();
});

test("user Gemini key overrides the env key", () => {
  saveAgentSettings({
    provider: "gemini",
    keys: { gemini: "user-gemini-key", openai: "", cursor: "" },
    models: { gemini: "gemini-3.5-flash" },
  });
  const resolved = getResolvedAgentSettings();
  expect(resolved.provider).toBe("gemini");
  expect(resolved.model).toBe("gemini-3.5-flash");
  expect(resolved.apiKey).toBe("user-gemini-key");
  expect(resolved.usingUserKey).toBe(true);
});

test("selecting ChatGPT uses the OpenAI key from settings", () => {
  saveAgentSettings({
    provider: "openai",
    keys: { openai: "sk-test-openai" },
    models: { openai: "gpt-4o" },
  });
  const resolved = getResolvedAgentSettings();
  expect(resolved.provider).toBe("openai");
  expect(resolved.model).toBe("gpt-4o");
  expect(resolved.apiKey).toBe("sk-test-openai");
  expect(resolved.meta.shortLabel).toBe("ChatGPT");
});

test("Claude can be chosen, with a personal key or the admin's key", () => {
  saveAgentSettings({ provider: "claude" });
  let resolved = getResolvedAgentSettings();
  expect(resolved.provider).toBe("claude");
  expect(resolved.model).toBe("claude-opus-5-6");
  expect(resolved.apiKey).toBe("");
  expect(resolved.hasKey).toBe(false);
  expect(getAvailableProviders()).not.toContain("claude");

  applyPlatformAiDefaults({ configured: { claude: true }, models: { claude: "claude-sonnet-5-6" } });
  resetAgentSettings();
  saveAgentSettings({ provider: "claude" });
  resolved = getResolvedAgentSettings();
  expect(resolved.keySource).toBe("admin");
  expect(resolved.hasKey).toBe(true);
  expect(resolved.model).toBe("claude-sonnet-5-6");
  expect(getAvailableProviders()).toContain("claude");

  saveAgentSettings({ keys: { claude: "sk-ant-own" } });
  expect(getResolvedAgentSettings().apiKey).toBe("sk-ant-own");
  applyPlatformAiDefaults({ configured: { claude: false } });
});

test("Cursor never stores an API key in the browser", () => {
  saveAgentSettings({
    provider: "cursor",
    keys: { cursor: "crsr_should_be_ignored" },
    models: { cursor: "composer-2" },
  });
  const resolved = getResolvedAgentSettings();
  expect(resolved.provider).toBe("cursor");
  expect(resolved.apiKey).toBe("");
  expect(resolved.keySource).toBe("admin");
  expect(resolved.model).toBe("composer-2.5");
});

test("a saved Gemini model that Google retired falls back to the default", () => {
  saveAgentSettings({ provider: "gemini", models: { gemini: "gemini-2.0-flash" } });
  expect(getResolvedAgentSettings().model).toBe("gemini-3.8-flash");
});
