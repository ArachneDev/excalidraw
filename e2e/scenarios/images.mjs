// Pictures: a project picture is loaded on the server, stored, and placed by the tab.
import { mkdirSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { loadImage } from "../../server/claude/images.js";
import { editImage } from "../../server/claude/image-edit.js";
import { boxPng } from "../../test/support/png.js";

const PNG = "iVBORw0KGgoAAAANSUhEUgAAAAQAAAACCAIAAADwyuo0AAAAEElEQVR4nGP4z8AARwzIHABvqgf5gNwAKAAAAABJRU5ErkJggg==";

export default async function ({ app, canvas, agent, OUT, path, op, stored, check }) {
  const root = agent.root();
  mkdirSync(root, { recursive: true });
  writeFileSync(path.join(root, "pic.png"), Buffer.from(PNG, "base64"));
  const file = await loadImage({ source: "pic.png", root, webEnabled: false });
  agent.addFile(file);
  const r = await op("image", { file, x: 2600, y: 0, width: 200, id: "pic" });
  const el = stored().find((e) => e.id === "pic");
  check("image: placed with the picture's aspect ratio", el?.type === "image" && el.width === 200 && el.height === 100 && el.status === "saved", JSON.stringify(r.error || el && [el.width, el.height, el.status]));
  check("image: file stored with the canvas", !!app.store.open(canvas.id).files[file.id] && el?.fileId === file.id);
  const shot = await op("screenshot", { region: { x: 2580, y: -20, w: 240, h: 140 } });
  if (shot.base64) writeFileSync(path.join(OUT, "image.png"), Buffer.from(shot.base64, "base64"));
  check("image: shows in a screenshot", !!shot.base64, shot.error);
  const dup = await op("image", { file, x: 2600, y: 200, id: "pic" });
  check("image: a used id is refused", /already used/.test(dup.error || ""), dup.error);

  // edit_image: remove the white background and trim, in place, keeping the scale.
  if (spawnSync("magick", ["-version"]).status !== 0) return console.log("SKIP edit_image: no ImageMagick");
  writeFileSync(path.join(root, "box.png"), boxPng());
  const boxFile = await loadImage({ source: "box.png", root });
  agent.addFile(boxFile);
  await op("image", { file: boxFile, x: 2600, y: 200, width: 400, id: "box" });
  const res = await editImage(app.store.open(canvas.id).files[boxFile.id], [{ op: "remove_background" }, { op: "trim" }]);
  agent.addFile(res.file);
  const ed = await op("replaceImage", { id: "box", file: res.file, before: res.before, after: res.after });
  const box = stored().find((e) => e.id === "box");
  check("edit_image: picture swapped, scale kept", !ed.error && box?.fileId === res.file.id && box.width === 202 && box.height === 102, JSON.stringify(ed.error || [box?.width, box?.height]));
  const cp = await op("replaceImage", { id: "box", file: res.file, before: res.after, after: res.after, copy: true });
  check("edit_image: copy placed beside", !cp.error && cp.created?.[0]?.x > box.x + box.width, JSON.stringify(cp.error || cp.created));
  const shot2 = await op("screenshot", { region: { x: 2580, y: 180, w: 700, h: 160 } });
  if (shot2.base64) writeFileSync(path.join(OUT, "image-edit.png"), Buffer.from(shot2.base64, "base64"));
}
