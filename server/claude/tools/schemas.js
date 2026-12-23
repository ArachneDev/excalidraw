// Shapes of the elements and changes Claude sends to add_elements and update_elements.
import { z } from "zod";

const point = z.tuple([z.number(), z.number()]);
const color = z.string().regex(/^(#[0-9a-fA-F]{3,8}|transparent)$/);
const links = z.array(z.object({ url: z.string().max(2000), label: z.string().max(60).optional() })).max(30).optional();

// Fields add_elements and update_elements share.
const look = {
  strokeColor: color.optional().describe("Border or line colour; a shape's label follows it unless the label has its own textColor"),
  backgroundColor: color.optional(),
  textColor: color.optional().describe("Colour of the text or label, separate from the border"),
  strokeStyle: z.enum(["solid", "dashed", "dotted"]).optional(),
  strokeWidth: z.number().min(0.5).max(16).optional().describe("Line thickness: 1 thin, 2 bold (default), 4 extra bold"),
  roughness: z.union([z.literal(0), z.literal(1), z.literal(2)]).optional().describe("0 clean (architect), 1 hand-drawn (default), 2 sketchy"),
  opacity: z.number().int().min(0).max(100).optional(),
  fontSize: z.number().min(8).max(120).optional(),
  fontFamily: z.enum(["hand", "sans", "code"]).optional().describe("hand (Excalifont, default), sans (Nunito) or code (Comic Shanns)"),
  textAlign: z.enum(["left", "center", "right"]).optional().describe("For text and labels"),
  verticalAlign: z.enum(["top", "middle", "bottom"]).optional().describe("For labels inside shapes"),
  locked: z.boolean().optional().describe("Locked elements can't be selected or moved on the canvas until unlocked"),
};

export const elementSchema = z.object({
  id: z.string().min(1).max(64).describe("Unique, short, meaningful id, e.g. risk-1"),
  type: z.enum(["rectangle", "ellipse", "diamond", "text", "arrow", "line", "frame"]),
  x: z.number().optional(),
  y: z.number().optional(),
  width: z.number().positive().optional(),
  height: z.number().positive().optional(),
  text: z.string().max(5000).optional().describe("For type text: the text"),
  label: z.string().max(2000).optional().describe("Text inside a shape, or on an arrow"),
  name: z.string().max(200).optional().describe("For type frame: the frame title"),
  start: z.string().optional().describe("For arrows: id of the element the arrow starts at"),
  end: z.string().optional().describe("For arrows: id of the element the arrow ends at"),
  points: z.array(point).min(2).max(50).optional().describe("For free arrows and lines: points relative to x,y"),
  frame: z.string().optional().describe("Id of the frame this element belongs in"),
  ...look,
  fillStyle: z.enum(["solid", "hachure", "cross-hatch"]).optional(),
  link: z.string().max(2000).optional(),
  links: links.describe("More links than the one link an element holds: small linked chips under it (ids <id>-link-1, …), grouped with it inside any group it is in"),
  source: z.string().max(500).optional().describe("Note path or URL this element is based on"),
});

export const changeSchema = z.object({
  id: z.string(),
  text: z.string().max(5000).optional().describe("New text (text element) or new label (shape)"),
  x: z.number().optional(),
  y: z.number().optional(),
  width: z.number().positive().optional(),
  height: z.number().positive().optional(),
  ...look,
  name: z.string().max(200).optional().describe("New title of a frame"),
  links: links.describe("Replace the element's link chips (made by links on add_elements, or new ones); [] removes them"),
  layer: z.enum(["front", "back"]).optional().describe("Bring to the front or send to the back (a frame moves with its contents)"),
  frame: z.string().nullable().optional(),
  link: z.string().max(2000).nullable().optional(),
  source: z.string().max(500).optional(),
});
