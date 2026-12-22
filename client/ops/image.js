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
