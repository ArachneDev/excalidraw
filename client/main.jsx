// The asset path must be set before Excalidraw loads, so fonts come from this origin.
window.EXCALIDRAW_ASSET_PATH = "/";
// The whole app is dark unless the owner chose light in this browser (see App.jsx).
document.documentElement.dataset.theme = localStorage.getItem("theme") === "light" ? "light" : "dark";
const { createRoot } = await import("react-dom/client");
const { App } = await import("./App.jsx");
await import("@excalidraw/excalidraw/index.css");
await import("./styles.css");
createRoot(document.getElementById("root")).render(<App />);
