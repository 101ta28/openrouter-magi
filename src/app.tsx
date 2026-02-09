import React, { useEffect, useMemo, useState } from "react";
import { Box, Text, useApp, useInput, useStdin, useStdout } from "ink";
import { aggregateVotes } from "./magi/judge";
import { loadMagiConfigs } from "./magi/prompts";
import { runMagi } from "./magi/runMagi";
import type { Decision, DecisionPayload, MagiResult, PanelState } from "./magi/types";
import { MagiPanel } from "./magi/ui";

interface AppProps {
  question: string;
  attachments: AttachmentInput[];
}

const LOG_LIMIT = 6;
const DIALOGUE_FEED_LIMIT = 12;
const DEFAULT_DIALOGUE_ROUNDS = 2;
const MAX_DIALOGUE_ROUNDS = 10;
const DEFAULT_DIALOGUE_MODE = "fixed_rounds";
const MAX_ATTACHMENT_PROMPT_CHARS = 4_000;

type DialogueMode = "fixed_rounds" | "until_consensus";

interface DialogueTurn {
  round: number;
  speakerId: string;
  speakerName: string;
  phase: "draft" | "update";
  output: DecisionPayload;
}

interface ConsensusState {
  reached: boolean;
  decision?: Decision;
  round?: number;
}

export interface AttachmentInput {
  path: string;
  content: string;
  error?: string;
}

function appendLog(logs: string[], line: string): string[] {
  const next = [...logs, line];
  return next.slice(-LOG_LIMIT);
}

function parseDialogueRounds(raw: string | undefined): number {
  const parsed = Number.parseInt(raw ?? `${DEFAULT_DIALOGUE_ROUNDS}`, 10);
  if (Number.isNaN(parsed)) {
    return DEFAULT_DIALOGUE_ROUNDS;
  }
  return Math.min(MAX_DIALOGUE_ROUNDS, Math.max(1, parsed));
}

function parseDialogueMode(raw: string | undefined): DialogueMode {
  return raw === "until_consensus" ? "until_consensus" : DEFAULT_DIALOGUE_MODE;
}

function getDecisionColor(decision: Decision): string {
  if (decision === "YES") return "green";
  if (decision === "NO") return "red";
  return "yellow";
}

function trimText(text: string, maxLen = 78): string {
  if (text.length <= maxLen) return text;
  return `${text.slice(0, maxLen - 3)}...`;
}

function buildAttachmentContext(attachments: AttachmentInput[]): string {
  if (attachments.length === 0) {
    return "No attachments.";
  }

  return attachments
    .map((attachment, idx) => {
      if (attachment.error) {
        return `Attachment ${idx + 1}: ${attachment.path}\nStatus: ERROR (${attachment.error})`;
      }

      const content = attachment.content.trim();
      const clipped = content.length > MAX_ATTACHMENT_PROMPT_CHARS;
      const excerpt = clipped ? `${content.slice(0, MAX_ATTACHMENT_PROMPT_CHARS)}\n...[truncated]` : content;
      return `Attachment ${idx + 1}: ${attachment.path}\nStatus: OK\nContent:\n${excerpt || "(empty file)"}`;
    })
    .join("\n\n");
}

function summarizeTurn(turn: DialogueTurn): string {
  const conditions = turn.output.conditions.length > 0 ? turn.output.conditions.join(" / ") : "(none)";
  const risks = (turn.output.risks ?? []).length > 0 ? (turn.output.risks ?? []).join(" / ") : "(none)";

  return [
    `Round ${turn.round} - ${turn.speakerName}`,
    `phase=${turn.phase}`,
    `decision=${turn.output.decision}`,
    `confidence=${turn.output.confidence.toFixed(2)}`,
    `rationale=${turn.output.rationale}`,
    `conditions=${conditions}`,
    `risks=${risks}`,
    `suggested_next=${turn.output.suggested_next || "(none)"}`
  ].join(" | ");
}

function buildDialoguePrompt(
  question: string,
  attachments: AttachmentInput[],
  turns: DialogueTurn[],
  round: number,
  speakerId: string,
  phase: "draft" | "update"
): string {
  const history = turns
    .filter((turn) => turn.speakerId !== speakerId)
    .map((turn) => summarizeTurn(turn))
    .join("\n");

  const historyText = history.length > 0 ? history : "No prior dialogue yet.";
  const attachmentContext = buildAttachmentContext(attachments);

  return [
    `Original question: ${question}`,
    "Attached references:",
    attachmentContext,
    `This is dialogue round ${round}.`,
    `Current phase: ${phase}.`,
    "Review the MAGI council dialogue history below (up to previous rounds) and revise your judgment if needed.",
    "Dialogue history:",
    historyText,
    phase === "draft"
      ? "Create your draft judgment for this round."
      : "Update your judgment after considering other models' draft opinions in this same round.",
    "Now return your updated final judgment in the required JSON schema only."
  ].join("\n\n");
}

function evaluateConsensus(
  latestById: Map<string, MagiResult>,
  expectedSpeakerIds: string[]
): ConsensusState {
  const decisions = expectedSpeakerIds
    .map((id) => latestById.get(id))
    .filter((result): result is MagiResult => result !== undefined && !result.error)
    .map((result) => result.output.decision);

  if (decisions.length !== expectedSpeakerIds.length) {
    return { reached: false };
  }

  const first = decisions[0];
  const reached = decisions.every((decision) => decision === first);
  if (!reached) {
    return { reached: false };
  }

  return { reached: true, decision: first };
}

function ExitKeyHandler({ onExit }: { onExit: () => void }) {
  useInput((input, key) => {
    if (input === "q" || key.escape) {
      onExit();
    }
  });

  return null;
}

export function App({ question, attachments }: AppProps) {
  const { exit } = useApp();
  const { isRawModeSupported } = useStdin();
  const { stdout } = useStdout();
  const configs = useMemo(() => loadMagiConfigs(), []);
  const streamEnabled = (process.env.OPENROUTER_STREAM ?? "true").toLowerCase() !== "false";
  const outputLanguage = (process.env.MAGI_OUTPUT_LANGUAGE ?? "Japanese").trim() || "Japanese";
  const dialogueMode = parseDialogueMode(process.env.MAGI_DIALOGUE_MODE);
  const dialogueRounds = parseDialogueRounds(process.env.MAGI_DIALOGUE_ROUNDS);
  const targetRounds = dialogueRounds;
  const resolvedQuestion = question.trim() || "Please review the attached files and provide your decision.";
  const attachmentErrors = attachments.filter((attachment) => attachment.error);

  const [panels, setPanels] = useState<PanelState[]>(() =>
    configs.map((cfg) => ({
      cfg,
      state: "idle",
      logs: []
    }))
  );
  const [started, setStarted] = useState(false);
  const [currentRound, setCurrentRound] = useState(0);
  const [consensusState, setConsensusState] = useState<ConsensusState>({ reached: false });
  const [dialogueFeed, setDialogueFeed] = useState<DialogueTurn[]>([]);
  const [isDialogueFinished, setIsDialogueFinished] = useState(false);

  useEffect(() => {
    let active = true;

    const start = async () => {
      if (!question.trim() && attachments.length === 0) {
        setPanels((prev) =>
          prev.map((panel) => ({
            ...panel,
            state: "error",
            logs: appendLog(panel.logs, "question and attachments are empty")
          }))
        );
        setIsDialogueFinished(true);
        return;
      }

      setStarted(true);
      setCurrentRound(0);
      setConsensusState({ reached: false });
      setDialogueFeed([]);
      setIsDialogueFinished(false);
      const dialogueTurns: DialogueTurn[] = [];
      const latestById = new Map<string, MagiResult>();
      const expectedSpeakerIds = configs.map((cfg) => cfg.id);

      for (let round = 1; round <= targetRounds; round += 1) {
        setCurrentRound(round);
        const historySnapshot = [...dialogueTurns];

        setPanels((prev) =>
          prev.map((panel) => ({
            ...panel,
            state: "running",
            logs: appendLog(panel.logs, `round ${round} draft start`)
          }))
        );

        const draftResults = await Promise.all(
          configs.map(async (cfg) => {
            const prompt = buildDialoguePrompt(resolvedQuestion, attachments, historySnapshot, round, cfg.id, "draft");
            const result = await runMagi(
              cfg,
              prompt,
              (line) => {
                if (!active) return;
                setPanels((prev) =>
                  prev.map((panel) =>
                    panel.cfg.id === cfg.id
                      ? {
                          ...panel,
                          logs: appendLog(panel.logs, line)
                        }
                      : panel
                  )
                );
              },
              { useSse: streamEnabled }
            );

            return { cfg, result };
          })
        );

        if (!active) return;

        const draftTurns: DialogueTurn[] = draftResults.map(({ cfg, result }) => ({
          round,
          speakerId: cfg.id,
          speakerName: cfg.name,
          phase: "draft",
          output: result.output
        }));

        setPanels((prev) =>
          prev.map((panel) => {
            const item = draftResults.find((entry) => entry.cfg.id === panel.cfg.id);
            if (!item) return panel;
            const { result } = item;
            return {
              ...panel,
              state: result.error ? "error" : "running",
              result,
              logs: appendLog(panel.logs, result.error ? `round ${round} draft error` : `round ${round} draft shared`)
            };
          })
        );

        const updateContext = [...historySnapshot, ...draftTurns];
        const roundResults = await Promise.all(
          configs.map(async (cfg) => {
            const prompt = buildDialoguePrompt(resolvedQuestion, attachments, updateContext, round, cfg.id, "update");
            const result = await runMagi(
              cfg,
              prompt,
              (line) => {
                if (!active) return;
                setPanels((prev) =>
                  prev.map((panel) =>
                    panel.cfg.id === cfg.id
                      ? {
                          ...panel,
                          logs: appendLog(panel.logs, line)
                        }
                      : panel
                  )
                );
              },
              { useSse: streamEnabled }
            );

            return { cfg, result };
          })
        );

        if (!active) return;

        for (const { cfg, result } of roundResults) {
          dialogueTurns.push({
            round,
            speakerId: cfg.id,
            speakerName: cfg.name,
            phase: "update",
            output: result.output
          });
          latestById.set(cfg.id, result);
        }
        const updateTurns: DialogueTurn[] = roundResults.map(({ cfg, result }) => ({
          round,
          speakerId: cfg.id,
          speakerName: cfg.name,
          phase: "update",
          output: result.output
        }));
        setDialogueFeed((prev) => [...prev, ...draftTurns, ...updateTurns].slice(-DIALOGUE_FEED_LIMIT));

        setPanels((prev) =>
          prev.map((panel) => {
            const item = roundResults.find((entry) => entry.cfg.id === panel.cfg.id);
            if (!item) return panel;
            const { result } = item;
            return {
              ...panel,
              state: result.error ? "error" : round >= targetRounds ? "done" : "running",
              result,
              logs: appendLog(
                panel.logs,
                result.error ? `round ${round} update error` : round >= targetRounds ? `round ${round} finished` : `round ${round} updated`
              )
            };
          })
        );

        if (!active) return;
        const consensus = evaluateConsensus(latestById, expectedSpeakerIds);
        if (dialogueMode === "until_consensus" && consensus.reached) {
          setConsensusState({ reached: true, decision: consensus.decision, round });
          setPanels((prev) =>
            prev.map((panel) =>
              panel.state === "error"
                ? panel
                : {
                    ...panel,
                    state: "done",
                    logs: appendLog(panel.logs, `consensus reached in round ${round}`)
                  }
            )
          );
          break;
        }
      }

      if (active) {
        setIsDialogueFinished(true);
      }
    };

    void start();

    return () => {
      active = false;
    };
  }, [attachments, configs, dialogueMode, question, resolvedQuestion, streamEnabled, targetRounds]);

  const results = panels.map((panel) => panel.result).filter((result) => result !== undefined);
  const aggregate = aggregateVotes(results);
  const stdoutWidth = stdout?.columns ?? 120;
  const isCompact = stdoutWidth < 140;

  return (
    <Box flexDirection="column">
      {isRawModeSupported && <ExitKeyHandler onExit={exit} />}
      <Text bold color="cyan">
        MAGI Council TUI
      </Text>
      <Text>question: {question || "(empty)"}</Text>
      <Text dimColor>attachments: {attachments.length}</Text>
      {attachmentErrors.length > 0 && <Text color="yellow">attachment errors: {attachmentErrors.length}</Text>}
      <Text dimColor>mode: {streamEnabled ? "SSE stream" : "non-stream"}</Text>
      <Text dimColor>language: {outputLanguage}</Text>
      <Text dimColor>
        dialogue mode: {dialogueMode === "until_consensus" ? "until_consensus" : "fixed_rounds"}
      </Text>
      <Text dimColor>
        rounds: {currentRound}/{targetRounds} {dialogueMode === "until_consensus" ? "(max)" : "(fixed)"}
      </Text>
      <Text dimColor>
        consensus:{" "}
        {consensusState.reached
          ? `reached (${consensusState.decision}) in round ${consensusState.round}`
          : dialogueMode === "until_consensus"
            ? "not reached yet / rule=all_same_decision"
            : "disabled in fixed_rounds mode"}
      </Text>
      <Text dimColor>
        {isRawModeSupported ? "press q or Esc to exit" : "raw input unsupported: automatic key exit disabled"}
      </Text>

      <Box marginTop={1} flexDirection={isCompact ? "column" : "row"}>
        {panels.map((panel) => (
          <MagiPanel key={panel.cfg.id} panel={panel} compact={isCompact} />
        ))}
      </Box>

      <Box marginTop={1} borderStyle="single" borderColor="gray" flexDirection="column" paddingX={1}>
        <Text bold>Attachments</Text>
        {attachments.length === 0 && <Text dimColor>(none)</Text>}
        {attachments.map((attachment, idx) => (
          <Text key={`attachment-${idx}`}>
            {attachment.error ? "ERR" : "OK"}: {attachment.path}
            {attachment.error ? ` (${trimText(attachment.error, 48)})` : ""}
          </Text>
        ))}
      </Box>

      <Box borderStyle="single" borderColor="cyan" flexDirection="column" paddingX={1}>
        <Text bold>Aggregation</Text>
        <Text>
          votes: YES={aggregate.votes.YES} / NO={aggregate.votes.NO} / CONDITIONAL={aggregate.votes.CONDITIONAL}
        </Text>
        <Text>avg confidence: {aggregate.averageConfidence.toFixed(2)}</Text>
        <Text color={aggregate.finalDecision === "YES" ? "green" : aggregate.finalDecision === "NO" ? "red" : "yellow"}>
          {isDialogueFinished ? "final decision" : "provisional decision"}: {aggregate.finalDecision}
        </Text>
        {consensusState.reached && (
          <Text color="green">
            consensus: reached in round {consensusState.round} ({consensusState.decision})
          </Text>
        )}
        {dialogueMode === "until_consensus" && !consensusState.reached && started && isDialogueFinished && (
          <Text color="yellow">consensus: not reached (stopped at max rounds)</Text>
        )}
        {aggregate.note && <Text color="yellow">note: {aggregate.note}</Text>}
        {!started && <Text dimColor>awaiting start...</Text>}
      </Box>

      <Box marginTop={1} borderStyle="single" borderColor="gray" flexDirection="column" paddingX={1}>
        <Text bold>Dialogue Feed</Text>
        {dialogueFeed.length === 0 && <Text dimColor>(no dialogue yet)</Text>}
        {dialogueFeed.map((turn, idx) => (
          <Text key={`${turn.round}-${turn.speakerId}-${idx}`}>
            <Text color="cyan">R{turn.round}</Text>
            <Text dimColor>{turn.phase === "draft" ? "[D]" : "[U]"}</Text>
            <Text> </Text>
            <Text color="white">{turn.speakerName}</Text>
            <Text>: </Text>
            <Text color={getDecisionColor(turn.output.decision)}>{turn.output.decision}</Text>
            <Text> ({turn.output.confidence.toFixed(2)}) </Text>
            <Text dimColor>{trimText(turn.output.rationale)}</Text>
          </Text>
        ))}
      </Box>
    </Box>
  );
}
