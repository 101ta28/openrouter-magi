import type { MagiConfig } from "./types";

const OPENROUTER_URL = "https://openrouter.ai/api/v1/chat/completions";

interface ChatMessage {
  role: "system" | "user";
  content: string;
}

interface ChatCompletionResponse {
  model?: string;
  choices?: Array<{
    message?: {
      content?:
        | string
        | Array<{
            type?: string;
            text?: string;
          }>;
    };
  }>;
}

type MessageContent =
  | string
  | Array<{
      type?: string;
      text?: string;
    }>
  | undefined;

interface StreamChunk {
  choices?: Array<{
    delta?: {
      content?: MessageContent;
    };
  }>;
  model?: string;
}

function normalizeContent(content: MessageContent): string {
  if (typeof content === "string") {
    return content;
  }

  if (Array.isArray(content)) {
    return content
      .map((part) => (typeof part?.text === "string" ? part.text : ""))
      .join("")
      .trim();
  }

  return "";
}

function buildRequestInit(
  cfg: MagiConfig,
  userPrompt: string,
  apiKey: string,
  controller: AbortController,
  stream: boolean
): RequestInit {
  const messages: ChatMessage[] = [
    { role: "system", content: cfg.rolePrompt },
    { role: "user", content: userPrompt }
  ];

  return {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`
    },
    body: JSON.stringify({
      model: cfg.model,
      messages,
      temperature: 0.2,
      stream
    }),
    signal: controller.signal
  };
}

function parseEventBlocks(buffer: string): { events: string[]; remainder: string } {
  const events: string[] = [];
  let start = 0;

  for (;;) {
    const separatorIndex = buffer.indexOf("\n\n", start);
    if (separatorIndex === -1) {
      break;
    }

    events.push(buffer.slice(start, separatorIndex));
    start = separatorIndex + 2;
  }

  return { events, remainder: buffer.slice(start) };
}

function extractDataPayload(eventBlock: string): string[] {
  return eventBlock
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.startsWith("data:"))
    .map((line) => line.slice(5).trim())
    .filter((line) => line.length > 0);
}

export async function callOpenRouterOnce(
  cfg: MagiConfig,
  userPrompt: string,
  timeoutMs = 120_000
): Promise<{ rawText: string; model: string }> {
  const apiKey = process.env.OPENROUTER_API_KEY;
  if (!apiKey) {
    throw new Error("OPENROUTER_API_KEY が未設定です");
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const res = await fetch(OPENROUTER_URL, buildRequestInit(cfg, userPrompt, apiKey, controller, false));

    if (!res.ok) {
      const errorBody = await res.text();
      throw new Error(`OpenRouter API error ${res.status}: ${errorBody.slice(0, 300)}`);
    }

    const data = (await res.json()) as ChatCompletionResponse;
    const content = normalizeContent(data.choices?.[0]?.message?.content);

    if (!content) {
      throw new Error("OpenRouter response に content がありません");
    }

    return {
      rawText: content,
      model: data.model || cfg.model
    };
  } catch (error) {
    if ((error as Error).name === "AbortError") {
      throw new Error(`タイムアウト: ${timeoutMs}ms を超過しました`);
    }
    throw error;
  } finally {
    clearTimeout(timeout);
  }
}

export async function callOpenRouterStream(
  cfg: MagiConfig,
  userPrompt: string,
  onDelta: (deltaText: string) => void,
  timeoutMs = 120_000
): Promise<{ rawText: string; model: string }> {
  const apiKey = process.env.OPENROUTER_API_KEY;
  if (!apiKey) {
    throw new Error("OPENROUTER_API_KEY が未設定です");
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const res = await fetch(OPENROUTER_URL, buildRequestInit(cfg, userPrompt, apiKey, controller, true));

    if (!res.ok) {
      const errorBody = await res.text();
      throw new Error(`OpenRouter API error ${res.status}: ${errorBody.slice(0, 300)}`);
    }

    if (!res.body) {
      throw new Error("SSE response body がありません");
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    let rawText = "";
    let responseModel = cfg.model;
    let doneSeen = false;

    while (true) {
      const { done, value } = await reader.read();
      if (done) {
        break;
      }

      buffer += decoder.decode(value, { stream: true });
      const { events, remainder } = parseEventBlocks(buffer);
      buffer = remainder;

      for (const eventBlock of events) {
        const payloads = extractDataPayload(eventBlock);
        for (const payload of payloads) {
          if (payload === "[DONE]") {
            doneSeen = true;
            continue;
          }

          const chunk = JSON.parse(payload) as StreamChunk;
          if (chunk.model) {
            responseModel = chunk.model;
          }

          const deltaText = normalizeContent(chunk.choices?.[0]?.delta?.content);
          if (deltaText) {
            rawText += deltaText;
            onDelta(deltaText);
          }
        }
      }
    }

    if (buffer.trim().length > 0) {
      const payloads = extractDataPayload(buffer);
      for (const payload of payloads) {
        if (payload === "[DONE]") {
          doneSeen = true;
          continue;
        }
        const chunk = JSON.parse(payload) as StreamChunk;
        const deltaText = normalizeContent(chunk.choices?.[0]?.delta?.content);
        if (deltaText) {
          rawText += deltaText;
          onDelta(deltaText);
        }
      }
    }

    if (!rawText.trim()) {
      throw new Error(doneSeen ? "SSE完了まで受信したが content が空です" : "SSEで有効な content を受信できませんでした");
    }

    return {
      rawText,
      model: responseModel
    };
  } catch (error) {
    if ((error as Error).name === "AbortError") {
      throw new Error(`タイムアウト: ${timeoutMs}ms を超過しました`);
    }
    throw error;
  } finally {
    clearTimeout(timeout);
  }
}
