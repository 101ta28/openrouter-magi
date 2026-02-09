import React, { useEffect, useMemo, useState } from "react";
import { Box, Text, useApp, useInput, useStdin, useStdout } from "ink";
import { aggregateVotes } from "./magi/judge";
import { loadMagiConfigs } from "./magi/prompts";
import { runMagi } from "./magi/runMagi";
import type { PanelState } from "./magi/types";
import { MagiPanel } from "./magi/ui";

interface AppProps {
  question: string;
}

const LOG_LIMIT = 6;

function appendLog(logs: string[], line: string): string[] {
  const next = [...logs, line];
  return next.slice(-LOG_LIMIT);
}

function ExitKeyHandler({ onExit }: { onExit: () => void }) {
  useInput((input, key) => {
    if (input === "q" || key.escape) {
      onExit();
    }
  });

  return null;
}

export function App({ question }: AppProps) {
  const { exit } = useApp();
  const { isRawModeSupported } = useStdin();
  const { stdout } = useStdout();
  const configs = useMemo(() => loadMagiConfigs(), []);
  const streamEnabled = (process.env.OPENROUTER_STREAM ?? "true").toLowerCase() !== "false";
  const outputLanguage = (process.env.MAGI_OUTPUT_LANGUAGE ?? "Japanese").trim() || "Japanese";

  const [panels, setPanels] = useState<PanelState[]>(() =>
    configs.map((cfg) => ({
      cfg,
      state: "idle",
      logs: []
    }))
  );
  const [started, setStarted] = useState(false);

  useEffect(() => {
    let active = true;

    const start = async () => {
      if (!question.trim()) {
        setPanels((prev) =>
          prev.map((panel) => ({
            ...panel,
            state: "error",
            logs: appendLog(panel.logs, "question is empty")
          }))
        );
        return;
      }

      setStarted(true);

      await Promise.all(
        configs.map(async (cfg) => {
          if (!active) return;

          setPanels((prev) =>
            prev.map((panel) =>
              panel.cfg.id === cfg.id
                ? { ...panel, state: "running", logs: appendLog(panel.logs, "agent boot") }
                : panel
            )
          );

          const result = await runMagi(cfg, question, (line) => {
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
          }, { useSse: streamEnabled });

          if (!active) return;

          setPanels((prev) =>
            prev.map((panel) =>
              panel.cfg.id === cfg.id
                ? {
                    ...panel,
                    state: result.error ? "error" : "done",
                    result,
                    logs: appendLog(panel.logs, result.error ? "finished with error" : "finished")
                  }
                : panel
            )
          );
        })
      );
    };

    void start();

    return () => {
      active = false;
    };
  }, [configs, question]);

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
      <Text dimColor>mode: {streamEnabled ? "SSE stream" : "non-stream"}</Text>
      <Text dimColor>language: {outputLanguage}</Text>
      <Text dimColor>
        {isRawModeSupported ? "press q or Esc to exit" : "raw input unsupported: automatic key exit disabled"}
      </Text>

      <Box marginTop={1} flexDirection={isCompact ? "column" : "row"}>
        {panels.map((panel) => (
          <MagiPanel key={panel.cfg.id} panel={panel} compact={isCompact} />
        ))}
      </Box>

      <Box borderStyle="single" borderColor="cyan" flexDirection="column" paddingX={1}>
        <Text bold>Aggregation</Text>
        <Text>
          votes: YES={aggregate.votes.YES} / NO={aggregate.votes.NO} / CONDITIONAL={aggregate.votes.CONDITIONAL}
        </Text>
        <Text>avg confidence: {aggregate.averageConfidence.toFixed(2)}</Text>
        <Text color={aggregate.finalDecision === "YES" ? "green" : aggregate.finalDecision === "NO" ? "red" : "yellow"}>
          final decision: {aggregate.finalDecision}
        </Text>
        {aggregate.note && <Text color="yellow">note: {aggregate.note}</Text>}
        {!started && <Text dimColor>awaiting start...</Text>}
      </Box>
    </Box>
  );
}
