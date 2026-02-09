import { parseMagiDecision, createFallbackDecision } from "./judge";
import { callOpenRouterOnce, callOpenRouterStream } from "./openrouter";
import type { MagiConfig, MagiResult } from "./types";

interface RunMagiOptions {
  useSse?: boolean;
  onPartial?: (text: string) => void;
}

export async function runMagi(
  cfg: MagiConfig,
  userPrompt: string,
  onLog: (line: string) => void,
  options?: RunMagiOptions
): Promise<MagiResult> {
  onLog("request started");
  const useSse = options?.useSse ?? true;

  try {
    let response: { rawText: string; model: string };
    if (useSse) {
      onLog("sse stream started");
      response = await callOpenRouterStream(cfg, userPrompt, (deltaText) => {
        options?.onPartial?.(deltaText);
      });
      onLog("sse stream completed");
    } else {
      response = await callOpenRouterOnce(cfg, userPrompt);
      onLog("response received");
    }

    const decision = parseMagiDecision(response.rawText);
    onLog(decision.note ? "parse adjusted" : "parse ok");

    return {
      id: cfg.id,
      name: cfg.name,
      model: response.model,
      output: decision,
      rawText: response.rawText
    };
  } catch (error) {
    const message = (error as Error).message;
    if (useSse) {
      onLog(`sse failed, fallback: ${message.slice(0, 80)}`);
      try {
        const fallback = await callOpenRouterOnce(cfg, userPrompt);
        onLog("fallback non-stream received");
        const decision = parseMagiDecision(fallback.rawText);
        onLog(decision.note ? "parse adjusted" : "parse ok");
        return {
          id: cfg.id,
          name: cfg.name,
          model: fallback.model,
          output: decision,
          rawText: fallback.rawText
        };
      } catch (fallbackError) {
        const fallbackMessage = (fallbackError as Error).message;
        onLog(`fallback failed: ${fallbackMessage.slice(0, 120)}`);
        return {
          id: cfg.id,
          name: cfg.name,
          model: cfg.model,
          output: createFallbackDecision(fallbackMessage),
          rawText: "",
          error: fallbackMessage
        };
      }
    }

    onLog(`error: ${message.slice(0, 120)}`);

    return {
      id: cfg.id,
      name: cfg.name,
      model: cfg.model,
      output: createFallbackDecision(message),
      rawText: "",
      error: message
    };
  }
}
