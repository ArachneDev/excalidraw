// Tool results: text, errors Claude can act on, and one-line element summaries.
export const text = (s) => ({ content: [{ type: "text", text: s }] });
export const fail = (s) => ({ content: [{ type: "text", text: s }], isError: true });
export const summarize = (els) => els.map((e) => `${e.id} ${e.type} @${Math.round(e.x)},${Math.round(e.y)} ${Math.round(e.w)}x${Math.round(e.h)}`).join("\n");
