// Shapes of the elements and changes Claude sends to add_elements and update_elements.
import { z } from "zod";

const point = z.tuple([z.number(), z.number()]);
const color = z.string().regex(/^(#[0-9a-fA-F]{3,8}|transparent)$/);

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
  strokeColor: color.optional(),
  backgroundColor: color.optional(),
  fillStyle: z.enum(["solid", "hachure", "cross-hatch"]).optional(),
  strokeStyle: z.enum(["solid", "dashed", "dotted"]).optional(),
  fontSize: z.number().min(8).max(120).optional(),
  textAlign: z.enum(["left", "center", "right"]).optional(),
  link: z.string().max(2000).optional(),
  source: z.string().max(500).optional().describe("Note path or URL this element is based on"),
});

export const changeSchema = z.object({
  id: z.string(),
  text: z.string().max(5000).optional().describe("New text (text element) or new label (shape)"),
  x: z.number().optional(),
  y: z.number().optional(),
  width: z.number().positive().optional(),
  height: z.number().positive().optional(),
  strokeColor: color.optional(),
  backgroundColor: color.optional(),
  strokeStyle: z.enum(["solid", "dashed", "dotted"]).optional(),
  fontSize: z.number().min(8).max(120).optional(),
  frame: z.string().nullable().optional(),
  link: z.string().max(2000).nullable().optional(),
  source: z.string().max(500).optional(),
});
