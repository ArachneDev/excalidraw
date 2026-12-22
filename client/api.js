async function call(method, url, body) {
  const res = await fetch(url, { method, headers: body ? { "content-type": "application/json" } : {}, body: body ? JSON.stringify(body) : undefined });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `${res.status}`);
  return data;
}
export const api = {
  config: () => call("GET", "/api/config"),
  projects: () => call("GET", "/api/projects"),
  canvases: () => call("GET", "/api/canvases"),
  createCanvas: (name, project, from) => call("POST", "/api/canvases", { name, project, from }),
  updateCanvas: (id, fields) => call("PATCH", `/api/canvases/${id}`, fields),
  deleteCanvas: (id) => call("DELETE", `/api/canvases/${id}`),
  library: () => call("GET", "/api/library"),
  saveLibrary: (libraryItems) => call("PUT", "/api/library", { libraryItems }),
};
