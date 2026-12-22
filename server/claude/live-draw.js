// Elements appear on the canvas while Claude is still writing add_elements: the tool
// input streams in (input_json_delta), and each element is drawn once its JSON is
// complete. The tool handler later skips what was already drawn.
import { PartialArrayReader } from "./partial-json.js";
import { toolName } from "./tools/index.js";

const STREAMED_TOOL = toolName("add_elements");

export function onStreamEvent(agent, s, ev) {
  if (!ev || !agent.run) return;
  if (ev.type === "content_block_start") {
    if (ev.content_block?.type === "tool_use" && ev.content_block.name === STREAMED_TOOL) s.readers.set(ev.index, new PartialArrayReader("elements"));
  } else if (ev.type === "content_block_delta") {
    if (ev.delta?.type === "text_delta") agent.broadcast({ t: "chatDelta", text: ev.delta.text });
    else if (ev.delta?.type === "input_json_delta") {
      const reader = s.readers.get(ev.index);
      if (reader) for (const el of reader.push(ev.delta.partial_json || "")) applyStreamed(agent, el);
    }
  } else if (ev.type === "content_block_stop") {
    s.readers.delete(ev.index);
  } else if (ev.type === "message_start") {
    agent.broadcast({ t: "chatDelta", reset: true });
  }
}

/** Draw one element while Claude is still writing the call; the tool handler later skips it. */
export function applyStreamed(agent, el) {
  const run = agent.run;
  if (!run || typeof el?.id !== "string" || run.streamApplied.has(el.id)) return;
  run.streamChain = run.streamChain.then(async () => {
    if (agent.run !== run || run.stopping) return;
    try {
      const res = await agent.op("add", { elements: [el], streaming: true });
      if (res.created?.length && !res.errors?.length) {
        run.streamApplied.add(el.id);
        run.unconfirmed.add(el.id);
        agent.pointAt(res.created);
      }
    } catch { /* the tool call itself will report problems */ }
  });
}
