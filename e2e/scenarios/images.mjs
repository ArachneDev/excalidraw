// Pictures: a project picture is loaded on the server, stored, and placed by the tab.
import { mkdirSync, writeFileSync } from "node:fs";
import { loadImage } from "../../server/claude/images.js";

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
}
