# Plugins

A plugin adds a feature to the canvas without touching Excalidraw itself. Plugins are
built into the app: each is a folder here and is listed in two files. There is no
runtime loading of outside code; the page's security policy allows only our own scripts.

```
plugins/
  manifests.js        every plugin's manifest (the server reads these)
  index.js            every plugin's client module (the browser loads these)
  <id>/manifest.js    plain data and pure functions, shared by server and browser
  <id>/client.jsx     the browser part: buttons, menu items, shortcuts, actions
```

The idea is close to the Obsidian Excalidraw plugin's scripts, which get an `ea` helper
object. Here a plugin gets `helpers` and its state lives in elements' `customData`, so it
syncs between tabs, saves and undoes like any other change.

## manifest.js

```js
export default {
  id: "collapse",                 // folder name, also the plugin_action name
  name: "Collapse long text",
  description: "One line for people.",
  agent: {                        // optional: what Claude knows and can call
    about: "One paragraph for Claude's prompt.",
    actions: { set: { description: "Collapse or expand elements", args: "{ ids: string[], collapsed: boolean }" } },
  },
  describe(el) {                  // optional: how get_scene shows an element to Claude
    return el.customData?.collapse ? { label: el.customData.collapse.full, tag: "collapsed" } : null;
  },
};
```

Keep it pure: no browser or Node imports. The prompt and Claude's tool list are built
from manifests, so they change only when a plugin changes (the prompt cache stays warm).

## client.jsx

Spread the manifest and add any of these:

| Field | What it does |
|---|---|
| `Overlay({api, elements, appState, helpers})` | React component drawn over the canvas. Scene to screen: `(x + appState.scrollX) * appState.zoom.value`. The layer lets clicks through, so give your buttons `pointer-events: auto` in `client/styles.css`. |
| `menu: [{label, run({api, helpers})}]` | Items in the main menu, under "Plugins". |
| `shortcuts: [{code, alt, shift, mod, run}]` | Keys, matched on `KeyboardEvent.code` (layout-independent). Not fired while typing. |
| `onChange({api, appState, helpers})` | After scene changes, at most once per frame. Keep it cheap; only commit when something is off. |
| `onPaste({api, event, at, helpers})` | A paste on the canvas, before Excalidraw sees it. `at` is the scene point under the mouse. Return true to take it over (Excalidraw then does nothing); false leaves it to Excalidraw. Not called while typing in a text. |
| `beforeTextEdit(helpers, scene, id)` | Before Claude changes an element's text. Return a function to run after the edit, or null. |
| `actions: {name(api, args, helpers)}` | What Claude calls through `plugin_action`. Validate `args`. Return `{message, elements, ids}`: `elements` are the touched elements (from `scene.commit()`), so the server stores them. |

`helpers` (from `client/ops/plugins.js`):

- `new Scene(api)`: a working copy. `get(id)`, `update(id, fields)`, `put(el)`, `boundText(el)`, `all`, `byId`, then `commit(captureUpdate)`. The default `NEVER` keeps a change out of the owner's undo history (use it for Claude's actions); pass `CaptureUpdateAction.IMMEDIATELY` for the owner's own clicks.
- `setText(scene, el, text, fontSize?)`, `refitLabel(scene, containerId, labelId)`: change text and keep labels wrapped and centred.
- `rerouteArrows(scene, movedIds)`: after moving or resizing shapes.
- `setFrame`, `measure`, `wrap`, `bbox`, `live`, `CaptureUpdateAction`.

## Adding one

1. Make `plugins/<id>/manifest.js` and `plugins/<id>/client.jsx`.
2. Add it to `manifests.js` and `index.js`.
3. Add tests: pure parts in `test/plugins/<id>.test.js`, browser behaviour in `e2e/scenarios/<id>.mjs`.
4. Build and run the tests (README, "CI").
