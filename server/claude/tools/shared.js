// Tool results: text, errors Claude can act on, and one-line element summaries.
/** Characters a tool result may hold: claude.ai caps one near 150k characters. */
export const MAX_RESULT_CHARS = 140_000;
export const text = (s) => ({ content: [{ type: "text", text: s }] });
export const fail = (s) => ({ content: [{ type: "text", text: s }], isError: true });
/** One log line per failed tool call: the message only, never the inputs. */
export const logFailure = (name, msg) => console.error(`tool ${name} failed: ${String(msg).slice(0, 300).replace(/\s+/g, " ")}`);
export const summarize = (els) => els.map((e) => `${e.id} ${e.type} @${Math.round(e.x)},${Math.round(e.y)} ${Math.round(e.w)}x${Math.round(e.h)}`).join("\n");
