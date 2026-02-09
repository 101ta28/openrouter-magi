import type { MagiConfig } from "./types";

function getOutputLanguage(): string {
  const raw = (process.env.MAGI_OUTPUT_LANGUAGE ?? "Japanese").trim();
  return raw.length > 0 ? raw : "Japanese";
}

function buildCommonRule(outputLanguage: string): string {
  return [
    "You are one member of MAGI council.",
    "Return JSON only. Do not output markdown, code fences, or any extra text.",
    "Output schema:",
    '{"decision":"YES|NO|CONDITIONAL","confidence":0..1,"rationale":"<=200 chars","conditions":[],"risks":[],"suggested_next":""}',
    "Use CONDITIONAL only when at least one concrete, verifiable blocking condition exists (deadline/metric/prerequisite).",
    "If conditions are abstract or generic, choose YES or NO instead of CONDITIONAL.",
    "rationale must be concise and practical.",
    `Language rule: rationale, conditions, risks, and suggested_next must be written in ${outputLanguage}.`
  ].join(" ");
}

function buildRolePrompts(outputLanguage: string) {
  const commonRule = buildCommonRule(outputLanguage);

  return {
    magi1: `${commonRule} Role: MAGI-1 (Logic/Rationality). Clarify constraints and choose the lowest-risk, highest-probability plan.`,
    magi2: `${commonRule} Role: MAGI-2 (Safety/Care). Prioritize people, operations, misuse risk, reputational risk, and psychological safety.`,
    magi3: `${commonRule} Role: MAGI-3 (Creativity/Implementation). Prioritize practical execution and short, concrete next actions.`
  };
}

const DEFAULT_MODELS = {
  magi1: "openai/gpt-4o-mini",
  magi2: "anthropic/claude-3.5-haiku",
  magi3: "google/gemini-2.0-flash-001"
};

export function loadMagiConfigs(): MagiConfig[] {
  const outputLanguage = getOutputLanguage();
  const rolePrompts = buildRolePrompts(outputLanguage);

  return [
    {
      id: "magi1",
      name: "MAGI-1",
      model: process.env.MAGI1_MODEL || DEFAULT_MODELS.magi1,
      rolePrompt: rolePrompts.magi1
    },
    {
      id: "magi2",
      name: "MAGI-2",
      model: process.env.MAGI2_MODEL || DEFAULT_MODELS.magi2,
      rolePrompt: rolePrompts.magi2
    },
    {
      id: "magi3",
      name: "MAGI-3",
      model: process.env.MAGI3_MODEL || DEFAULT_MODELS.magi3,
      rolePrompt: rolePrompts.magi3
    }
  ];
}
