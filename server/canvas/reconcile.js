// EXCALIDRAW-INTERNAL: a port of data/reconcile.ts; diff it against the new version.
// Merge rule ported from upstream Excalidraw v0.18.1 packages/excalidraw/data/reconcile.ts (MIT):
// the higher version wins; on a tie the lower versionNonce wins. Order follows the
// fractional `index` (string compare), elements without one go last.

export function remoteWins(local, remote) {
  if (!local) return true;
  if (local.version > remote.version) return false;
  if (local.version === remote.version && local.versionNonce < remote.versionNonce) return false;
  if (local.version === remote.version && local.versionNonce === remote.versionNonce) return false;
  return true;
}

/** Merge incoming elements into a Map<id, element>. Returns the elements that were accepted. */
export function mergeInto(map, incoming) {
  const accepted = [];
  for (const el of incoming) {
    if (!el || typeof el.id !== "string" || typeof el.version !== "number") continue;
    if (remoteWins(map.get(el.id), el)) {
      map.set(el.id, el);
      accepted.push(el);
    }
  }
  return accepted;
}

export function ordered(map) {
  return [...map.values()].sort((a, b) => {
    const ia = a.index ?? null, ib = b.index ?? null;
    if (ia === ib) return 0;
    if (ia === null) return 1;
    if (ib === null) return -1;
    return ia < ib ? -1 : 1;
  });
}

/** Drop deleted elements older than maxAgeMs (tombstones). */
export function pruneTombstones(map, maxAgeMs, now = Date.now()) {
  for (const [id, el] of map) {
    if (el.isDeleted && typeof el.updated === "number" && now - el.updated > maxAgeMs) map.delete(id);
  }
}

export function randomNonce() {
  return Math.floor(Math.random() * 2 ** 31);
}

/** A copy of `el` with fields changed, version bumped and a new nonce, as a writer must send it. */
export function bumped(el, fields = {}) {
  return { ...el, ...fields, version: (el.version || 0) + 1, versionNonce: randomNonce(), updated: Date.now() };
}
