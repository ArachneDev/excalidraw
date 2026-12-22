// Which canvas is open: the id in the URL hash, else the most recent canvas (or a
// new one). Everything about the open canvas is in canvas/Canvas.jsx.
import { useEffect, useState } from "react";
import { api } from "./net/api.js";
import { Canvas } from "./canvas/Canvas.jsx";
import { canvasFromHash, libraryReturn } from "./canvas/library.js";

export function App() {
  const [canvasId, setCanvasId] = useState(canvasFromHash());
  const [error, setError] = useState(null);

  useEffect(() => {
    const onHash = () => setCanvasId(canvasFromHash());
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);

  // No canvas in the URL: open the most recent one, or make the first.
  useEffect(() => {
    if (canvasId) return;
    (async () => {
      try {
        const { canvases } = await api.canvases();
        const c = canvases[0] || (await api.createCanvas("First canvas"));
        if (libraryReturn()) setCanvasId(c.id); // keep the hash for the library import
        else location.hash = c.id;
      } catch (err) {
        setError(err.message);
      }
    })();
  }, [canvasId]);

  if (error) return <div className="fatal">Couldn't load: {error}</div>;
  if (!canvasId) return null;
  return <Canvas key={canvasId} canvasId={canvasId} />;
}
