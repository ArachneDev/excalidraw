// Placing a picture Claude loaded on the server (server/claude/images.js).
import { convertToExcalidrawElements } from "@excalidraw/excalidraw";
import { setFrame } from "./elements.js";
import { Scene, summary } from "./scene.js";

/** The picture's own width and height, read by the browser. */
function naturalSize(dataURL) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve({ w: img.naturalWidth || 1, h: img.naturalHeight || 1 });
    img.onerror = () => reject(new Error("the browser couldn't read that picture"));
    img.src = dataURL;
  });
}

export async function image(api, { file, x, y, width = 400, id, frame }) {
  const scene = new Scene(api);
  if (id && scene.byId.has(id)) throw new Error(`id ${id} is already used`);
  const { w, h } = await naturalSize(file.dataURL);
  // EXCALIDRAW-INTERNAL: BinaryFileData fields and image skeletons; status "saved" so it isn't shown as loading.
  api.addFiles([file]);
  const [el] = convertToExcalidrawElements([{ type: "image", id, fileId: file.id, x, y, width, height: (width * h) / w }], { regenerateIds: false });
  scene.put({ ...el, status: "saved", customData: { by: "claude" } });
  setFrame(scene, el, frame);
  const touched = scene.commit();
  return { created: touched.filter((e) => e.id === el.id).map(summary), elements: touched };
}

/** Swap in an edited picture (server/claude/image-edit.js), keeping its scale; or place it beside. */
export function replaceImage(api, { id, file, before, after, copy }) {
  const scene = new Scene(api);
  const el = scene.get(id);
  if (!el || el.type !== "image") throw new Error(`${id} isn't a picture`);
  const scale = el.width / (before.w || 1);
  const width = after.w * scale, height = after.h * scale;
  api.addFiles([file]);
  let targetId = id;
  if (copy) {
    const [c] = convertToExcalidrawElements([{ type: "image", fileId: file.id, x: el.x + el.width + 40, y: el.y, width, height }]);
    scene.put({ ...c, status: "saved", customData: { by: "claude" } });
    setFrame(scene, c, el.frameId);
    targetId = c.id;
  } else {
    // EXCALIDRAW-INTERNAL: image elements' crop field (0.18) refers to the old picture's pixels.
    scene.update(id, { fileId: file.id, width, height, crop: null, status: "saved" });
  }
  const touched = scene.commit();
  return { created: touched.filter((e) => e.id === targetId).map(summary), elements: touched };
}
