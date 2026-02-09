import React from "react";
import { Box, Text } from "ink";
import type { Decision, PanelState } from "./types";

interface MagiPanelProps {
  panel: PanelState;
  compact?: boolean;
}

function getStateColor(state: PanelState["state"]): string {
  switch (state) {
    case "running":
      return "yellow";
    case "done":
      return "green";
    case "error":
      return "red";
    default:
      return "gray";
  }
}

function getDecisionColor(decision: Decision): string {
  if (decision === "YES") return "green";
  if (decision === "NO") return "red";
  return "yellow";
}

function getDecisionBadge(decision: Decision): { fg: string; bg: string } {
  if (decision === "YES") return { fg: "black", bg: "green" };
  if (decision === "NO") return { fg: "white", bg: "red" };
  return { fg: "black", bg: "yellow" };
}

export function MagiPanel({ panel, compact = false }: MagiPanelProps) {
  const result = panel.result?.output;
  const decisionColor = result ? getDecisionColor(result.decision) : undefined;
  const decisionBadge = result ? getDecisionBadge(result.decision) : undefined;

  return (
    <Box
      borderStyle="round"
      borderColor={decisionColor ?? getStateColor(panel.state)}
      flexDirection="column"
      paddingX={1}
      width={compact ? undefined : "33%"}
      minWidth={compact ? undefined : 24}
      marginRight={compact ? 0 : 1}
      marginBottom={compact ? 1 : 0}
      flexGrow={1}
    >
      <Text bold>
        {panel.cfg.name} ({panel.cfg.model})
      </Text>
      <Text color={decisionColor ?? getStateColor(panel.state)}>state: {panel.state}</Text>

      <Text>
        logs: {panel.logs.length > 0 ? "" : "(none)"}
      </Text>
      {panel.logs.map((line, idx) => (
        <Text dimColor key={`${panel.cfg.id}-log-${idx}`}>
          - {line}
        </Text>
      ))}
      {panel.state === "running" && (
        <>
          <Text color="yellow">[ MAGI CORE ANALYSIS IN PROGRESS ]</Text>
          <Text dimColor>pattern: {panel.cfg.id.toUpperCase()}-JUDGEMENT-ROUTE</Text>
          <Text dimColor>synchronization: ACTIVE / decision lock: PENDING</Text>
        </>
      )}

      {result && (
        <>
          <Text>
            decision:{" "}
            <Text color={decisionBadge?.fg} backgroundColor={decisionBadge?.bg}>
              {" "}{result.decision}{" "}
            </Text>
          </Text>
          <Text>confidence: {result.confidence.toFixed(2)}</Text>
          <Text>rationale: {result.rationale}</Text>
          {result.conditions.length > 0 && <Text>conditions: {result.conditions.join(" / ")}</Text>}
          {result.suggested_next && <Text>next: {result.suggested_next}</Text>}
        </>
      )}

      {panel.result?.error && <Text color="red">error: {panel.result.error}</Text>}
    </Box>
  );
}
