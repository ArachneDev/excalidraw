// Shared by the server and the browser: plain data and pure functions only.
//
// A collapsed element keeps its full text in customData.collapse.full and shows only
// its first line plus a "⋯ N more lines" marker. For a shape with a label the data
// sits on the shape; for a free text element on the text itself.

export const MARKER = "⋯";

export function splitHeading(full) {
  const lines = String(full).split("\n");
  let heading = lines[0];
  let rest = lines.slice(1).filter((l, i, a) => l.trim() || a.slice(i).some((x) => x.trim()));
  // One long line: the first sentence, or the first 40 characters, is the heading.
  if (!rest.length && heading.length > 48) {
    const m = heading.match(/^(.{12,60}?[.!?:])\s/);
    const cut = m ? m[1].length : heading.lastIndexOf(" ", 40) > 12 ? heading.lastIndexOf(" ", 40) : 40;
    return { heading: heading.slice(0, cut).trimEnd(), hidden: heading.slice(cut).trim(), lines: 0 };
  }
  return { heading, hidden: rest.join("\n"), lines: rest.filter((l) => l.trim()).length };
}

/** The text shown while collapsed. */
export function collapsedText(full) {
  const { heading, hidden, lines } = splitHeading(full);
  if (!hidden) return heading;
  return `${heading}\n${MARKER} ${lines > 0 ? `${lines} more line${lines === 1 ? "" : "s"}` : "more"}`;
}

/** Whether there is anything to hide. */
export function canCollapse(full) {
  return !!splitHeading(full || "").hidden;
}

export default {
  id: "collapse",
  name: "Collapse long text",
  description: "Boxes and text can be collapsed to their first line, with a ▸/▾ toggle.",
  // For Claude: what the plugin means and the actions it can call through plugin_action.
  agent: {
    about: "Boxes and text elements can be collapsed to their first line (the heading). get_scene shows a collapsed element's full text and the tag [collapsed]. Edit its text as usual with update_elements; it stays collapsed. Put a short heading on the first line of long text, so it collapses well.",
    actions: {
      set: {
        description: "Collapse or expand elements",
        args: "{ ids: string[], collapsed: boolean }",
      },
    },
  },
  /** How get_scene shows an element: the full text and a tag while collapsed. */
  describe(el) {
    const c = el.customData?.collapse;
    return c && typeof c.full === "string" ? { label: c.full, tag: "collapsed" } : null;
  },
};
