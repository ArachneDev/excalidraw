// The streaming input of a Claude session: messages pushed in while the session
// stays open, consumed by the Agent SDK as an async iterator.
export class InputQueue {
  constructor() { this.items = []; this.waiters = []; this.closed = false; }
  push(m) { if (this.closed) return; const w = this.waiters.shift(); if (w) w({ value: m, done: false }); else this.items.push(m); }
  close() { this.closed = true; for (const w of this.waiters.splice(0)) w({ value: undefined, done: true }); }
  [Symbol.asyncIterator]() {
    return { next: () => (this.items.length ? Promise.resolve({ value: this.items.shift(), done: false }) : this.closed ? Promise.resolve({ value: undefined, done: true }) : new Promise((r) => this.waiters.push(r))) };
  }
}

export const userMessage = (text) => ({ type: "user", message: { role: "user", content: text }, parent_tool_use_id: null });
