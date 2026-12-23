// Text that fits: measuring, word-wrapping and centring labels the way Excalidraw sizes them.
import { convertToExcalidrawElements } from "@excalidraw/excalidraw";
import { randomId } from "./scene.js";

// EXCALIDRAW-INTERNAL: font ids and label sizing copy Excalidraw's; the e2e wrap checks catch drift.
// Excalidraw 0.18.1 font ids -> CSS family names (packages/common FONT_FAMILY).
export const FAMILY = { 1: "Virgil", 2: "Helvetica", 3: "Cascadia", 5: "Excalifont", 6: "Nunito", 7: "Lilita One", 8: "Comic Shanns", 9: "Liberation Sans" };
// The font names Claude can set -> the same ids.
const FONTS = { hand: 5, sans: 6, code: 8 };
let measureCtx = null;
export function measure(text, el) {
  measureCtx ??= document.createElement("canvas").getContext("2d");
  measureCtx.font = `${el.fontSize}px ${FAMILY[el.fontFamily] || "Excalifont"}, Xiaolai, Segoe UI Emoji`;
  return measureCtx.measureText(text).width;
}

/** Word-wrap to maxWidth (long words are broken by character). */
export function wrap(text, el, maxWidth) {
  const out = [];
  for (const para of String(text).split("\n")) {
    let line = "";
    for (const word of para.split(/(\s+)/)) {
      const next = line + word;
      if (!line || measure(next, el) <= maxWidth) { line = next; continue; }
      out.push(line.trimEnd());
      line = word.trimStart();
      while (measure(line, el) > maxWidth && line.length > 1) {
        let i = line.length - 1;
        while (i > 1 && measure(line.slice(0, i), el) > maxWidth) i--;
        out.push(line.slice(0, i));
        line = line.slice(i);
      }
    }
    out.push(line.trimEnd());
  }
  return out;
}

/** Wrap and centre a shape's label inside it; grow the shape's height if the text needs it. */
export function refitLabel(scene, containerId, labelId) {
  const c = scene.byId.get(containerId), label = scene.byId.get(labelId);
  const PAD = 5;
  // Inner box: as Excalidraw sizes bound text (ellipse ~ w/√2, diamond ~ w/2).
  const inner = (w) => (c.type === "ellipse" ? w / Math.SQRT2 : c.type === "diamond" ? w / 2 : w) - PAD * 2;
  if (c.type === "arrow") {
    const w = measure(label.originalText, label), h = label.fontSize * (label.lineHeight || 1.25);
    scene.update(labelId, { text: label.originalText, width: w, height: h });
    return;
  }
  const lines = wrap(label.originalText, label, Math.max(20, inner(c.width)));
  const lineH = label.fontSize * (label.lineHeight || 1.25);
  const width = Math.max(...lines.map((l) => measure(l, label)), 1), height = lines.length * lineH;
  const innerH = c.type === "ellipse" ? c.height / Math.SQRT2 : c.type === "diamond" ? c.height / 2 : c.height;
  if (height + PAD * 2 > innerH) {
    const scale = c.type === "ellipse" ? Math.SQRT2 : c.type === "diamond" ? 2 : 1;
    scene.update(containerId, { height: Math.ceil((height + PAD * 4) * scale) });
  }
  const box = scene.byId.get(containerId);
  // Alignment as Excalidraw places bound text: centred by default, or against the inner box's edge.
  const align = label.textAlign || "center", valign = label.verticalAlign || "middle";
  const k = c.type === "ellipse" ? 1 / Math.SQRT2 : c.type === "diamond" ? 0.5 : 1;
  const iw = box.width * k, ih = box.height * k;
  const ix = box.x + (box.width - iw) / 2 + PAD, iy = box.y + (box.height - ih) / 2 + PAD;
  const x = align === "left" ? ix : align === "right" ? ix + iw - PAD * 2 - width : box.x + box.width / 2 - width / 2;
  const y = valign === "top" ? iy : valign === "bottom" ? iy + ih - PAD * 2 - height : box.y + box.height / 2 - height / 2;
  scene.update(labelId, { text: lines.join("\n"), width, height, textAlign: align, verticalAlign: valign, x, y });
}

/** Text format fields Claude can set: size, font, alignment. A bare number is a font size. */
function formatOf(fmt) {
  const f = typeof fmt === "number" ? { fontSize: fmt } : fmt || {};
  const o = {};
  if (f.fontSize) o.fontSize = f.fontSize;
  if (f.fontFamily) o.fontFamily = FONTS[f.fontFamily] ?? f.fontFamily;
  if (f.textAlign) o.textAlign = f.textAlign;
  if (f.verticalAlign) o.verticalAlign = f.verticalAlign;
  return o;
}
export const fontId = (name) => FONTS[name];

/** Put new text into a text element or a shape's label (creating the label if needed). */
export function setText(scene, el, text, fmt) {
  const f = formatOf(fmt);
  if (el.type === "text") {
    const next = { fontSize: el.fontSize, fontFamily: el.fontFamily, textAlign: el.textAlign, ...f };
    const [fresh] = convertToExcalidrawElements([{ type: "text", x: el.x, y: el.y, text, ...next }], { regenerateIds: true });
    return scene.update(el.id, { text, originalText: text, width: fresh.width, height: fresh.height, lineHeight: fresh.lineHeight, ...next });
  }
  let label = scene.boundText(el);
  if (label) {
    scene.update(label.id, { text, originalText: text, ...f, ...(f.fontFamily ? { lineHeight: lineHeightOf(f.fontFamily) } : {}) });
  } else {
    const tmp = convertToExcalidrawElements([{ type: "rectangle", x: el.x, y: el.y, width: el.width || 200, height: el.height || 80, label: { text, fontSize: 16, ...f } }], { regenerateIds: true });
    label = { ...tmp.find((e) => e.type === "text"), id: randomId(), containerId: el.id, frameId: el.frameId ?? null, groupIds: el.groupIds };
    scene.put(label);
    scene.update(el.id, { boundElements: [...(el.boundElements || []), { id: label.id, type: "text" }] });
  }
  refitLabel(scene, el.id, label.id);
  return scene.byId.get(el.id);
}

/** Excalidraw's line height for a font, read from a converted text element. */
function lineHeightOf(fontFamily) {
  const [t] = convertToExcalidrawElements([{ type: "text", x: 0, y: 0, text: "x", fontFamily }], { regenerateIds: true });
  return t.lineHeight;
}
