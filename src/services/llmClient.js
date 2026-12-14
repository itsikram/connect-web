import {
  getResolvedAgentSettings,
  getCursorServerConfigured,
  setCursorServerConfigured,
  setCursorLiveModels,
  applyPlatformAiDefaults,
} from "./aiAgentSettings";

const extractGeminiText = (data, { trim = true } = {}) => {
  const text =
    data?.candidates?.[0]?.content?.parts
      ?.map((part) => part?.text || "")
      .join("") || "";
  return trim ? text.trim() : text;
};

export const isGeminiQuotaError = (status, data) => {
  const apiStatus = String(data?.error?.status || "").toUpperCase();
  const message = String(data?.error?.message || "").toLowerCase();
  return (
    status === 429 ||
    apiStatus === "RESOURCE_EXHAUSTED" ||
    message.includes("quota") ||
    message.includes("rate limit") ||
    message.includes("resource exhausted")
  );
};

const isGeminiTransientError = (status, data) => {
  const message = String(data?.error?.message || data?.message || "").toLowerCase();
  return (
    isGeminiQuotaError(status, data) ||
    [500, 502, 503, 504].includes(status) ||
    message.includes("high demand") ||
    message.includes("overloaded") ||
    message.includes("temporarily unavailable") ||
    message.includes("service unavailable")
  );
};

let activeGeminiKeyIndex = 0;
// Used when the selected model has been retired by Google (HTTP 404).
const GEMINI_FALLBACK_MODEL = "gemini-flash-latest";
const GEMINI_FETCH_MS = 16000;
// Gemini can spend several seconds starting a response, especially during
// provider load. Keep JSON/action requests within a useful interactive budget.
const GEMINI_JSON_MS = 20000;

// Gemini 3 / "-latest" models may think even when asked not to, and thought
// tokens count against maxOutputTokens. Without this allowance short replies
// and JSON plans get cut off mid-way.
const GEMINI_THINKING_ALLOWANCE = 512;
const geminiThinksAnyway = (model = "") =>
  /gemini-3|-latest$/i.test(String(model));
// A reply that stops early costs nothing extra, but a limit that is too low
// cuts a JSON plan or a Bangla reply in half (Bangla needs several times more
// tokens than English). The server uses the same limits.
const JSON_MIN_TOKENS = 700;
const MAX_OUTPUT_TOKENS = 2048;
export const geminiOutputCap = (json, maxTokens, model = "") =>
  Math.min(json ? Math.max(maxTokens, JSON_MIN_TOKENS) : maxTokens, MAX_OUTPUT_TOKENS) +
  (geminiThinksAnyway(model) ? GEMINI_THINKING_ALLOWANCE : 0);

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const isCompleteJson = (text) => {
  try {
    JSON.parse(String(text || "").trim());
    return true;
  } catch {
    return false;
  }
};

const isGeminiNotFound = (status, data) => {
  if (status === 404) return true;
  const message = String(data?.error?.message || "").toLowerCase();
  return (
    message.includes("not found") ||
    message.includes("no longer available") ||
    message.includes("unknown model") ||
    message.includes("is not supported")
  );
};

/**
 * Aborts when nothing arrives for `timeoutMs`. `touch()` restarts the clock on
 * every piece of a streamed reply, so a long answer is never cut off midway.
 */
const withIdleTimeout = (userSignal, timeoutMs) => {
  const controller = new AbortController();
  const abort = () => controller.abort();
  let timer = setTimeout(abort, timeoutMs);
  if (userSignal) {
    if (userSignal.aborted) abort();
    else userSignal.addEventListener("abort", abort, { once: true });
  }
  return {
    signal: controller.signal,
    touch: () => {
      clearTimeout(timer);
      timer = setTimeout(abort, timeoutMs);
    },
    cleanup: () => {
      clearTimeout(timer);
      if (userSignal) userSignal.removeEventListener("abort", abort);
    },
  };
};

const geminiUrl = (model, apiKey) =>
  `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    model,
  )}:generateContent?key=${encodeURIComponent(apiKey)}`;

const toGeminiParts = (content) => {
  if (!Array.isArray(content)) {
    return typeof content === "string" && content.trim() ? [{ text: content }] : [];
  }
  return content.flatMap((part) => {
    if (part?.type === "text" && String(part.text || "").trim()) {
      return [{ text: String(part.text) }];
    }
    const image = String(part?.image_url?.url || "").match(
      /^data:(image\/[^;,]+);base64,([\s\S]+)$/,
    );
    return image ? [{ inlineData: { mimeType: image[1], data: image[2] } }] : [];
  });
};

const toGeminiContents = (messages = []) => {
  const contents = [];
  for (const msg of messages) {
    const role = msg.role === "assistant" ? "model" : "user";
    if (!contents.length && role !== "user") continue;
    const parts = toGeminiParts(msg.content);
    if (parts.length) contents.push({ role, parts });
  }
  return contents;
};

// Thinking makes the agent slow, so ask for none. Models differ in which
// setting they accept; the first one a model takes is remembered.
const THINKING_CONFIGS = [
  { thinkingBudget: 0 },
  { thinkingLevel: "minimal" },
  { thinkingLevel: "low" },
  null,
];
const thinkingSteps = new Map();
const retiredModels = new Set();
const takesThinkingConfig = (model = "") =>
  /gemini-(2\.5|3)|-latest$/i.test(String(model)) && !/lite/i.test(String(model));

const geminiBody = ({ settings, system, messages, json, temperature, maxTokens }) => ({
  systemInstruction: system ? { parts: [{ text: system }] } : undefined,
  contents: toGeminiContents(messages),
  generationConfig: {
    temperature,
    topK: json ? 4 : 12,
    topP: json ? 0.6 : 0.8,
    maxOutputTokens: geminiOutputCap(json, maxTokens, settings.model),
    candidateCount: 1,
    ...(json ? { responseMimeType: "application/json" } : {}),
  },
});

const geminiError = (status, data, operationLabel) => {
  const error = new Error(
    data?.error?.message || `${operationLabel} failed with HTTP ${status}`,
  );
  error.status = status;
  error.quota = isGeminiQuotaError(status, data);
  error.transient = isGeminiTransientError(status, data);
  return error;
};

/** One Gemini request; returns the successful response or throws. */
const postGemini = async ({ urlFor, model, apiKey, body, operationLabel, signal }) => {
  let activeModel = retiredModels.has(model) ? GEMINI_FALLBACK_MODEL : model;
  for (;;) {
    const step = thinkingSteps.get(activeModel) || 0;
    const thinkingConfig = takesThinkingConfig(activeModel) ? THINKING_CONFIGS[step] : null;
    // eslint-disable-next-line no-await-in-loop
    const response = await fetch(urlFor(activeModel, apiKey), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        ...body,
        generationConfig: {
          ...body.generationConfig,
          ...(thinkingConfig ? { thinkingConfig } : {}),
        },
      }),
      signal,
    });
    if (response.ok) return response;
    // eslint-disable-next-line no-await-in-loop
    const data = await response.json().catch(() => null);
    if (
      response.status === 400 &&
      thinkingConfig &&
      /thinking/i.test(String(data?.error?.message || ""))
    ) {
      thinkingSteps.set(activeModel, step + 1);
      continue;
    }
    if (isGeminiNotFound(response.status, data) && activeModel !== GEMINI_FALLBACK_MODEL) {
      // Selected model retired by Google: continue on a current model.
      retiredModels.add(activeModel);
      activeModel = GEMINI_FALLBACK_MODEL;
      continue;
    }
    throw geminiError(response.status, data, operationLabel);
  }
};

/** Runs a request with each key in turn while Gemini is busy or over quota. */
const withGeminiKeys = async (apiKeys, operationLabel, run) => {
  if (!apiKeys.length) {
    throw new Error("Gemini API key is not configured");
  }
  let lastError = null;
  const startingKeyIndex = activeGeminiKeyIndex;
  // A busy model often answers a moment later, also with a single key.
  const attempts = Math.max(apiKeys.length, 2);
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    const keyIndex = (startingKeyIndex + attempt) % apiKeys.length;
    try {
      // eslint-disable-next-line no-await-in-loop
      const result = await run(apiKeys[keyIndex]);
      activeGeminiKeyIndex = keyIndex;
      return result;
    } catch (error) {
      if (!error?.transient) throw error;
      lastError = error;
      activeGeminiKeyIndex = (keyIndex + 1) % apiKeys.length;
      if (attempt + 1 >= attempts) break;
      if (attempt + 1 >= apiKeys.length) {
        if (error.quota) break;
        // eslint-disable-next-line no-await-in-loop
        await wait(400);
      } else {
        console.warn(
          `[Gemini] ${operationLabel} quota exceeded; trying API key ${attempt + 2} of ${apiKeys.length}.`,
        );
      }
    }
  }
  const keys = apiKeys.length === 1 ? "key" : "keys";
  const summary = lastError?.quota
    ? `All ${apiKeys.length} configured Gemini API ${keys} ${
        apiKeys.length === 1 ? "has" : "have"
      } exceeded quota.`
    : `Gemini is temporarily busy across all ${apiKeys.length} configured API ${keys}. Please try again in a moment.`;
  const error = new Error(
    lastError?.message ? `${summary} Last error: ${lastError.message}` : summary,
  );
  error.status = lastError?.status;
  throw error;
};

const completeGemini = async (request) => {
  const { settings, json, operationLabel, timeoutMs } = request;
  const { signal, cleanup } = withIdleTimeout(
    null,
    timeoutMs || (json ? GEMINI_JSON_MS : GEMINI_FETCH_MS),
  );
  const send = (body) =>
    withGeminiKeys(settings.apiKeys, operationLabel, async (apiKey) => {
      const response = await postGemini({
        urlFor: geminiUrl,
        model: settings.model,
        apiKey,
        body,
        operationLabel,
        signal,
      });
      return response.json().catch(() => null);
    });

  try {
    const body = geminiBody(request);
    let data;
    try {
      data = await send(body);
    } catch (error) {
      // Some models have no JSON mode; the prompt alone still asks for JSON.
      if (!json || error?.status !== 400) throw error;
      const { responseMimeType, ...generationConfig } = body.generationConfig;
      data = await send({ ...body, generationConfig });
    }
    const text = extractGeminiText(data);
    if (!text) {
      throw new Error(`${operationLabel} returned an empty response`);
    }
    return text;
  } catch (error) {
    if (signal.aborted) throw new Error("Gemini request timed out");
    throw error;
  } finally {
    cleanup();
  }
};

const geminiStreamUrl = (model, apiKey) =>
  `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    model,
  )}:streamGenerateContent?alt=sse&key=${encodeURIComponent(apiKey)}`;

const parseSseBlock = (block = "") => {
  const dataLines = [];
  for (const line of String(block).split(/\r?\n/)) {
    if (line.startsWith("data:")) dataLines.push(line.slice(5).trimStart());
  }
  return dataLines.join("\n");
};

const emitSsePayload = (raw, onData) => {
  if (!raw || raw === "[DONE]") return;
  try {
    onData(JSON.parse(raw));
  } catch {
    onData({ text: raw });
  }
};

const readSseStream = async (response, onData) => {
  if (!response?.body || typeof response.body.getReader !== "function") {
    const text = await response.text();
    if (text) emitSsePayload(text, onData);
    return;
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";

  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    let boundary = buffer.search(/\r?\n\r?\n/);
    while (boundary !== -1) {
      const block = buffer.slice(0, boundary);
      buffer = buffer.slice(boundary).replace(/^\r?\n\r?\n/, "");
      emitSsePayload(parseSseBlock(block), onData);
      boundary = buffer.search(/\r?\n\r?\n/);
    }

    const lastNl = buffer.lastIndexOf("\n");
    if (lastNl < 0) continue;
    const head = buffer.slice(0, lastNl + 1);
    const tail = buffer.slice(lastNl + 1);
    const remain = [];
    const lines = head.split(/\r?\n/);
    for (let i = 0; i < lines.length; i += 1) {
      const line = lines[i];
      if (!line) continue;
      if (!line.startsWith("data:")) {
        remain.push(line);
        continue;
      }
      const raw = line.slice(5).trimStart();
      if (!raw || raw === "[DONE]") continue;
      try {
        onData(JSON.parse(raw));
      } catch {
        remain.push(line);
      }
    }
    buffer = remain.length ? `${remain.join("\n")}\n${tail}` : tail;
  }

  emitSsePayload(parseSseBlock(buffer), onData);
};

const streamGemini = async (request) => {
  const { settings, json, operationLabel, onDelta, timeoutMs } = request;
  const { signal, touch, cleanup } = withIdleTimeout(
    request.signal,
    timeoutMs || (json ? GEMINI_JSON_MS : GEMINI_FETCH_MS),
  );
  const body = geminiBody(request);
  try {
    return await withGeminiKeys(settings.apiKeys, operationLabel, async (apiKey) => {
      const response = await postGemini({
        urlFor: geminiStreamUrl,
        model: settings.model,
        apiKey,
        body,
        operationLabel,
        signal,
      });
      touch();

      let text = "";
      let streamError = null;
      if (response.body && typeof response.body.getReader === "function") {
        await readSseStream(response, (payload) => {
          touch();
          if (payload?.error) {
            streamError = geminiError(payload.error.code, payload, operationLabel);
            return;
          }
          const chunk =
            extractGeminiText(payload, { trim: false }) ||
            (typeof payload?.text === "string" ? payload.text : "");
          if (!chunk) return;
          text += chunk;
          onDelta?.(text);
        });
      } else {
        text = extractGeminiText(await response.json().catch(() => null));
        if (text) onDelta?.(text);
      }
      if (streamError) throw streamError;
      if (!text.trim()) {
        throw new Error(`${operationLabel} returned an empty response`);
      }
      return text;
    });
  } finally {
    cleanup();
  }
};

let apiClientPromise = null;
const getApiClient = () => {
  if (!apiClientPromise) {
    apiClientPromise = import("../api/api").then((mod) => mod.default);
  }
  return apiClientPromise;
};

let streamHelpersPromise = null;
const getStreamHelpers = () => {
  if (!streamHelpersPromise) {
    streamHelpersPromise = Promise.all([
      import("../utils/storageUtils"),
      import("../utils/offlineUtils"),
    ]);
  }
  return streamHelpersPromise;
};

let geminiPreconnected = false;
const preconnectGemini = () => {
  if (geminiPreconnected || typeof document === "undefined") return;
  geminiPreconnected = true;
  const dns = document.createElement("link");
  dns.rel = "dns-prefetch";
  dns.href = "https://generativelanguage.googleapis.com";
  document.head.appendChild(dns);
  const link = document.createElement("link");
  link.rel = "preconnect";
  link.href = "https://generativelanguage.googleapis.com";
  link.crossOrigin = "anonymous";
  document.head.appendChild(link);
};

const serverPayload = ({ settings, system, messages, json, temperature, maxTokens }) => ({
  provider: settings.provider,
  model: settings.model,
  system,
  messages,
  json,
  temperature,
  maxTokens,
  // Web plans actions from its own catalog; the server's tool list uses
  // different (mobile) action names.
  useTools: false,
  ...((settings.provider === "openai" || settings.provider === "gemini") &&
  settings.usingUserKey &&
  settings.apiKey
    ? { apiKey: settings.apiKey }
    : {}),
});

const completeViaServer = async ({ timeoutMs, ...request }) => {
  const { settings } = request;
  try {
    const api = await getApiClient();
    const response = await api.post("/ai-chat/complete", serverPayload(request), {
      timeout: settings.provider === "cursor" ? 90000 : timeoutMs || 30000,
    });
    const text = String(response.data?.text || "").trim();
    if (!text) {
      throw new Error(
        response.data?.message || "The provider returned an empty reply",
      );
    }
    return text;
  } catch (error) {
    throw new Error(
      error.response?.data?.message ||
        error.message ||
        `${settings.meta.shortLabel} request failed`,
    );
  }
};

const streamViaServer = async ({
  settings,
  system,
  messages,
  json,
  temperature,
  maxTokens,
  onDelta,
  signal,
  timeoutMs: requestedTimeoutMs,
}) => {
  const [{ getUserFromStorage }, { getServerAddress }] = await getStreamHelpers();
  const token = getUserFromStorage()?.accessToken || "";
  const timeoutMs =
    settings.provider !== "cursor" && settings.provider !== "ollama" && requestedTimeoutMs
      ? requestedTimeoutMs
      : settings.provider === "cursor"
      ? 90000
      : settings.provider === "ollama"
        ? 180000
        : json
          ? 30000
          : 18000;
  const { signal: fetchSignal, touch, cleanup } = withIdleTimeout(signal, timeoutMs);

  try {
    const payload = serverPayload({
      settings,
      system,
      messages,
      json,
      temperature,
      maxTokens,
    });

    const response = await fetch(
      `${getServerAddress()}/api/ai-chat/complete-stream`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "text/event-stream",
          Authorization: token,
        },
        body: JSON.stringify(payload),
        signal: fetchSignal,
      },
    );

    if (!response.ok) {
      const data = await response.json().catch(() => null);
      throw new Error(
        data?.message ||
          `${settings.meta.shortLabel} stream failed with HTTP ${response.status}`,
      );
    }

    touch();
    let text = "";
    let streamError = null;
    await readSseStream(response, (payloadEvent) => {
      touch();
      if (payloadEvent?.error) {
        streamError = new Error(String(payloadEvent.error));
        return;
      }
      if (typeof payloadEvent?.text === "string") {
        text = payloadEvent.text;
        onDelta?.(text);
      }
    });
    // Half of a JSON plan is not an answer; half of a written reply still is.
    if (streamError && (!text.trim() || (json && !isCompleteJson(text)))) {
      throw streamError;
    }
    if (!text.trim()) {
      throw new Error("The provider returned an empty reply");
    }
    return text;
  } catch (error) {
    if (error?.name === "AbortError" || signal?.aborted || fetchSignal.aborted) {
      throw error;
    }
    if (settings.provider === "cursor") throw error;
    if (/quota|resource exhausted|rate limit|timed out/i.test(String(error?.message || ""))) {
      throw error;
    }
    const fallback = await completeViaServer({
      settings,
      system,
      messages,
      json,
      temperature,
      maxTokens,
    });
    onDelta?.(fallback);
    return fallback;
  } finally {
    cleanup();
  }
};

export const fetchAiProviderStatus = async () => {
  try {
    const { default: api } = await import("../api/api");
    const response = await api.get("/ai-chat/providers");
    applyPlatformAiDefaults(response.data || {});
    if (typeof response.data?.cursor?.configured === "boolean") {
      setCursorServerConfigured(response.data.cursor.configured);
    }
    if (Array.isArray(response.data?.cursor?.models)) {
      setCursorLiveModels(response.data.cursor.models);
    }
    return response.data;
  } catch (_) {
    return {
      cursor: { configured: getCursorServerConfigured() === true },
    };
  }
};

export const warmupCursorProvider = async () => {
  try {
    const settings = getResolvedAgentSettings();
    if (settings.provider === "gemini") {
      preconnectGemini();
      getStreamHelpers().catch(() => {});
      const key = String(settings.apiKeys?.[0] || settings.apiKey)
        .split(",")[0]
        .trim();
      if (!key) return;
      fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
          settings.model,
        )}?key=${encodeURIComponent(key)}`,
        { method: "GET" },
      ).catch(() => {});
      return;
    }
    getStreamHelpers().catch(() => {});
    if (settings.provider !== "cursor") return;
    const api = await getApiClient();
    await api.post(
      "/ai-chat/warmup",
      { model: settings.model },
      { timeout: 8000 },
    );
  } catch (_) {}
};

const assertProviderReady = () => {
  const settings = getResolvedAgentSettings();
  if (!settings.hasKey) {
    throw new Error(
      `No API key configured for ${settings.meta.shortLabel}. Add it in Connect Admin → Settings → AI, or paste a personal key here.`,
    );
  }
  if (settings.providerEnabled === false) {
    throw new Error(
      `${settings.meta.shortLabel} is disabled in Connect Admin AI settings.`,
    );
  }
  return settings;
};

// The app's own Gemini key can run out; the server can then answer with its
// key or another provider. A personal key is never replaced: the user chose it
// and needs to see why it fails.
const canUseServerInstead = (settings) => !settings.usingUserKey;

export const completeChat = async ({
  system = "",
  messages = [],
  json = false,
  temperature = 0.7,
  maxTokens = 1024,
  operationLabel = "AI request",
  timeoutMs,
} = {}) => {
  const settings = assertProviderReady();

  const request = { settings, system, messages, json, temperature, maxTokens, timeoutMs };

  if (settings.provider === "gemini" && settings.apiKey) {
    try {
      return await completeGemini({ ...request, operationLabel });
    } catch (error) {
      if (!canUseServerInstead(settings)) throw error;
    }
  }

  return completeViaServer(request);
};

export const streamChat = async ({
  system = "",
  messages = [],
  json = false,
  temperature = 0.7,
  maxTokens = 1024,
  operationLabel = "AI request",
  onDelta,
  signal,
  timeoutMs,
} = {}) => {
  const settings = assertProviderReady();

  if (settings.provider === "gemini" && settings.apiKey) {
    try {
      return await streamGemini({
        settings,
        system,
        messages,
        json,
        temperature,
        maxTokens,
        operationLabel,
        onDelta,
        signal,
        timeoutMs,
      });
    } catch (error) {
      if (error?.name === "AbortError" || signal?.aborted) throw error;
      if (!canUseServerInstead(settings)) throw error;
    }
  }

  return streamViaServer({
    settings,
    system,
    messages,
    json,
    temperature,
    maxTokens,
    onDelta,
    signal,
    timeoutMs,
  });
};

export const pingCurrentProvider = async () => {
  const settings = getResolvedAgentSettings();
  const text = await completeChat({
    system: "Reply with the single word OK.",
    messages: [{ role: "user", content: "ping" }],
    temperature: 0,
    maxTokens: 16,
    operationLabel: "Connection test",
  });
  return {
    ok: true,
    provider: settings.meta.shortLabel,
    model: settings.model,
    reply: text.slice(0, 120),
  };
};

export { extractGeminiText };
