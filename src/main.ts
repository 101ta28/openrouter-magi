import "dotenv/config";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import React from "react";
import { render } from "ink";
import { App, type AttachmentInput } from "./app";

const args = typeof Bun !== "undefined" ? Bun.argv.slice(2) : process.argv.slice(2);
const FILE_FLAGS = new Set(["--file", "-f"]);

function parseCli(rawArgs: string[]): { question: string; filePaths: string[]; parseErrors: string[] } {
  const questionParts: string[] = [];
  const filePaths: string[] = [];
  const parseErrors: string[] = [];

  for (let i = 0; i < rawArgs.length; i += 1) {
    const token = rawArgs[i];
    if (FILE_FLAGS.has(token)) {
      const next = rawArgs[i + 1];
      if (next && !FILE_FLAGS.has(next)) {
        filePaths.push(next);
        i += 1;
      } else {
        parseErrors.push(`${token} にファイルパスが指定されていません`);
      }
      continue;
    }

    questionParts.push(token);
  }

  return {
    question: questionParts.join(" ").trim(),
    filePaths,
    parseErrors
  };
}

function loadAttachments(filePaths: string[], parseErrors: string[]): AttachmentInput[] {
  const loaded = filePaths.map((filePath) => {
    const resolvedPath = resolve(process.cwd(), filePath);
    try {
      const content = readFileSync(resolvedPath, "utf8");
      return {
        path: filePath,
        content
      };
    } catch (error) {
      return {
        path: filePath,
        content: "",
        error: (error as Error).message
      };
    }
  });

  const parseErrorAttachments = parseErrors.map((message) => ({
    path: "(cli)",
    content: "",
    error: message
  }));

  return [...parseErrorAttachments, ...loaded];
}

const parsed = parseCli(args);
const attachments = loadAttachments(parsed.filePaths, parsed.parseErrors);

render(
  React.createElement(App, {
    question: parsed.question,
    attachments
  })
);
