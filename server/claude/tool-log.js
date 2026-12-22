// How a tool call appears in the chat log: its short name and the one detail that
// says what it did (a count, a file name, a question).
import path from "node:path";
import { CANVAS_SERVER } from "./tools/index.js";

export function describeToolUse(b) {
  const name = String(b.name || "").replace(`mcp__${CANVAS_SERVER}__`, "");
  const i = b.input || {};
  const n = i.elements?.length ?? i.changes?.length ?? i.ids?.length ?? i.nodes?.length;
  const detail = i.question ? `: ${String(i.question).slice(0, 80)}` : i.file_path ? `: ${path.basename(i.file_path)}` : i.pattern ? `: ${i.pattern}` : i.query ? `: ${String(i.query).slice(0, 80)}` : n != null ? ` (${n})` : "";
  return `${name}${detail}`;
}
