// Claude shown as a collaborator: its cursor where it works, its elements outlined.
import { CaptureUpdateAction } from "@excalidraw/excalidraw";

const CLAUDE_COLOR = { background: "#ffd8a8", stroke: "#e8590c" };

/** Show (or hide) Claude as a collaborator: cursor at the work, its elements outlined. */
export function showClaude(api, claude) {
  if (!api) return;
  const collaborators = new Map();
  if (claude) {
    collaborators.set("claude", {
      id: "claude",
      username: "Claude",
      color: CLAUDE_COLOR,
      pointer: { x: claude.x, y: claude.y, tool: "pointer" },
      selectedElementIds: Object.fromEntries((claude.ids || []).map((id) => [id, true])),
    });
  }
  api.updateScene({ collaborators, captureUpdate: CaptureUpdateAction.NEVER });
}
