export const DECISIONS = ["YES", "NO", "CONDITIONAL"] as const;

export type Decision = (typeof DECISIONS)[number];
export type MagiState = "idle" | "running" | "done" | "error";

export interface DecisionPayload {
  decision: Decision;
  confidence: number;
  rationale: string;
  conditions: string[];
  risks?: string[];
  suggested_next?: string;
  note?: string;
}

export interface MagiConfig {
  id: string;
  name: string;
  model: string;
  rolePrompt: string;
}

export interface MagiResult {
  id: string;
  name: string;
  model: string;
  output: DecisionPayload;
  rawText: string;
  error?: string;
}

export interface VoteCount {
  YES: number;
  NO: number;
  CONDITIONAL: number;
}

export interface AggregatedDecision {
  votes: VoteCount;
  finalDecision: Decision;
  note?: string;
  averageConfidence: number;
}

export interface PanelState {
  cfg: MagiConfig;
  state: MagiState;
  logs: string[];
  result?: MagiResult;
}
