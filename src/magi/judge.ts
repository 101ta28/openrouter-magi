import { DECISIONS, type AggregatedDecision, type Decision, type DecisionPayload, type MagiResult } from "./types";

function isDecision(value: unknown): value is Decision {
  return typeof value === "string" && DECISIONS.includes(value as Decision);
}

function clampConfidence(value: unknown): number {
  if (typeof value !== "number" || Number.isNaN(value)) {
    return 0.2;
  }
  return Math.max(0, Math.min(1, value));
}

function sanitizeText(value: unknown, maxLen = 200): string {
  if (typeof value !== "string") {
    return "";
  }
  return value.trim().slice(0, maxLen);
}

function sanitizeStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) {
    return [];
  }

  return value
    .filter((item): item is string => typeof item === "string")
    .map((item) => item.trim())
    .filter((item) => item.length > 0)
    .slice(0, 8);
}

function isConcreteCondition(text: string): boolean {
  if (text.trim().length < 12) {
    return false;
  }

  const markerPattern =
    /(\d|%|日|週|月|年|時間|時|まで|以内|以上|以下|未満|完了|実施|満た|必須|提出|承認|if|when|unless|before|after|by|within|must|require)/i;
  return markerPattern.test(text);
}

function hasStrongNegativeSignal(text: string): boolean {
  const pattern = /(違法|禁止|危険|重大|致命|不可|破綻|事故|漏洩|ハラスメント|abuse|illegal|unsafe|severe|critical|harm|fatal)/i;
  return pattern.test(text);
}

function inferBinaryDecision(rationale: string, conditions: string[], risks: string[]): Decision {
  const combined = [rationale, ...conditions, ...risks].join(" ");
  return hasStrongNegativeSignal(combined) ? "NO" : "YES";
}

function extractJsonObject(rawText: string): string {
  const trimmed = rawText.trim();
  if (!trimmed) {
    throw new Error("レスポンスが空です");
  }

  try {
    JSON.parse(trimmed);
    return trimmed;
  } catch {
    const start = trimmed.indexOf("{");
    const end = trimmed.lastIndexOf("}");
    if (start === -1 || end === -1 || end <= start) {
      throw new Error("JSONオブジェクトを抽出できませんでした");
    }
    return trimmed.slice(start, end + 1);
  }
}

export function createFallbackDecision(reason: string): DecisionPayload {
  return {
    decision: "CONDITIONAL",
    confidence: 0.2,
    rationale: "JSONとして解釈できなかったため保守的にCONDITIONALと判定しました",
    conditions: ["JSONのみで再試行してください", reason.slice(0, 120)],
    risks: ["出力フォーマットが要件を満たしていません"],
    suggested_next: "JSONスキーマ準拠で再実行"
  };
}

export function parseMagiDecision(rawText: string): DecisionPayload {
  try {
    const jsonText = extractJsonObject(rawText);
    const parsed = JSON.parse(jsonText) as Record<string, unknown>;

    let decision: Decision = isDecision(parsed.decision) ? parsed.decision : "CONDITIONAL";
    const confidence = clampConfidence(parsed.confidence);
    const rationale = sanitizeText(parsed.rationale) || "理由の記載が不足しているためCONDITIONALとします";
    const conditions = sanitizeStringArray(parsed.conditions);
    const risks = sanitizeStringArray(parsed.risks);
    const suggestedNext = sanitizeText(parsed.suggested_next, 200);
    const notes: string[] = [];

    if (!isDecision(parsed.decision)) {
      notes.push("decision が不正なため CONDITIONAL に補正");
    }

    if (decision === "CONDITIONAL") {
      const hasAnyCondition = conditions.length > 0;
      const hasConcreteCondition = conditions.some((condition) => isConcreteCondition(condition));
      if (!hasAnyCondition || !hasConcreteCondition) {
        decision = inferBinaryDecision(rationale, conditions, risks);
        notes.push("CONDITIONAL の条件が具体性不足のため YES/NO に補正");
      }
    }

    const normalizedConditions =
      decision === "CONDITIONAL"
        ? conditions.length > 0
          ? conditions
          : ["判断条件の明示が不足しています"]
        : [];

    return {
      decision,
      confidence,
      rationale,
      conditions: normalizedConditions,
      risks: risks.length > 0 ? risks : undefined,
      suggested_next: suggestedNext || undefined,
      note: notes.length > 0 ? notes.join(" / ") : undefined
    };
  } catch (error) {
    return createFallbackDecision((error as Error).message);
  }
}

export function aggregateVotes(results: MagiResult[]): AggregatedDecision {
  const votes = {
    YES: 0,
    NO: 0,
    CONDITIONAL: 0
  };

  if (results.length === 0) {
    return {
      votes,
      finalDecision: "CONDITIONAL",
      note: "結果待ち",
      averageConfidence: 0
    };
  }

  let confidenceSum = 0;

  for (const result of results) {
    votes[result.output.decision] += 1;
    confidenceSum += result.output.confidence;
  }

  const entries = Object.entries(votes) as Array<[Decision, number]>;
  const maxVote = Math.max(...entries.map(([, count]) => count));
  const winners = entries.filter(([, count]) => count === maxVote).map(([decision]) => decision);

  if (winners.length > 1) {
    return {
      votes,
      finalDecision: "CONDITIONAL",
      note: "同票のため最終判定をCONDITIONALに設定",
      averageConfidence: Number((confidenceSum / results.length).toFixed(2))
    };
  }

  return {
    votes,
    finalDecision: winners[0],
    averageConfidence: Number((confidenceSum / results.length).toFixed(2))
  };
}
