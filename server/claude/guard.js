// PreToolUse hook: file tools may only touch the project folder (realpath, so a
// symlink can't lead out), and web tools only run when the chat's web toggle is on.
import { realpathSync, existsSync } from "node:fs";
import path from "node:path";

const FILE_TOOLS = new Set(["Read", "Glob", "Grep"]);
const WEB_TOOLS = new Set(["WebSearch", "WebFetch"]);

function resolveReal(p) {
  // Walk up to the nearest existing parent so a not-yet-existing path still resolves.
  let cur = p;
  const rest = [];
  while (!existsSync(cur)) {
    rest.unshift(path.basename(cur));
    const up = path.dirname(cur);
    if (up === cur) break;
    cur = up;
  }
  return path.join(realpathSync(cur), ...rest);
}

export function insideFolder(root, candidate) {
  const realRoot = realpathSync(root);
  const abs = path.isAbsolute(candidate) ? candidate : path.join(realRoot, candidate);
  const real = resolveReal(path.normalize(abs));
  return real === realRoot || real.startsWith(realRoot + path.sep);
}

/** Decide one tool call. Returns null to allow, or a reason string to deny. */
export function decide({ toolName, input, root, webEnabled, allowedNames }) {
  if (WEB_TOOLS.has(toolName)) return webEnabled ? null : "Web search is turned off for this chat. Answer from the project notes, or tell the owner to turn on web search.";
  if (FILE_TOOLS.has(toolName)) {
    const paths = [input?.file_path, input?.path].filter((p) => typeof p === "string" && p);
    for (const p of paths) if (!insideFolder(root, p)) return `${p} is outside the project folder. Only files in this project can be read.`;
    if (toolName === "Glob" && typeof input?.pattern === "string" && (input.pattern.includes("..") || path.isAbsolute(input.pattern))) {
      return "Glob patterns must stay inside the project folder.";
    }
    return null;
  }
  if (allowedNames && !allowedNames.has(toolName)) return `The tool ${toolName} isn't available here.`;
  return null;
}

/** The SDK hook callback. `state()` returns { root, webEnabled }. */
export function makeGuardHook(state, allowedNames) {
  return async (input) => {
    if (input.hook_event_name !== "PreToolUse") return {};
    const { root, webEnabled } = state();
    let reason;
    try {
      reason = decide({ toolName: input.tool_name, input: input.tool_input, root, webEnabled, allowedNames });
    } catch (err) {
      reason = `Path check failed: ${err.message}`;
    }
    if (!reason) return {};
    return { hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "deny", permissionDecisionReason: reason } };
  };
}
