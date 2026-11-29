// Shortcut-dispatch contract: every command id in the SHORTCUTS registry
// must resolve to a working handler, and every handler branch must trace
// back to a registered command. A key bound to an id nobody dispatches is
// a dead key (the Kuulas Shift+End class of bug).
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { SHORTCUTS, matchShortcut } from "../../static/js/shortcuts.js";

const main = readFileSync(new URL("../../static/js/main.js", import.meta.url), "utf8");
const catalog = readFileSync(new URL("../../static/js/catalog.js", import.meta.url), "utf8");
const registryIds = new Set(SHORTCUTS.map((s) => s.id));

const block = main.split("// ─── Keyboard shortcuts ───")[1].split("// ─── Drag audio")[0];
const handledInMain = new Set([...block.matchAll(/shortcut === "(\w+)"/g)].map((m) => m[1]));

function makeTransportContext(shortcut) {
  const calls = [];
  const spy = (name) => (...args) => calls.push([name, ...args]);
  const sandbox = {
    document: { addEventListener: (_ev, fn) => { sandbox.keydown = fn; } },
    transport: () => ({ getCurrentTime: () => 10 }),
    matchShortcut: () => shortcut,
    togglePlayPause: spy("play"),
    setPlayheadTime: spy("seek"),
    loopBtn: { click: spy("loop") },
    toggleMetronome: spy("metronome"),
    setLoopStart: spy("loopIn"),
    setLoopEnd: spy("loopOut"),
    updateLoopRegionVisual: () => {},
    loopEnabled: true,
    loopStart: 2,
    loopEnd: 8,
    calls,
  };
  vm.runInNewContext(block, sandbox);
  return sandbox;
}

describe("transport dispatch", () => {
  it("registers a dispatch branch for every transport command the registry lists", () => {
    for (const row of SHORTCUTS.filter((s) => s.scope === "transport")) {
      assert.ok(handledInMain.has(row.id), `no dispatch branch for transport command "${row.id}"`);
    }
  });
  it("runs a handler for each registered transport command", () => {
    for (const row of SHORTCUTS.filter((s) => s.scope === "transport")) {
      const ctx = makeTransportContext(row.id);
      const e = { preventDefault() { this.prevented = true; } };
      ctx.keydown(e);
      assert.ok(ctx.calls.length > 0, `dispatching "${row.id}" ran no handler`);
      assert.equal(e.prevented, true, `dispatching "${row.id}" did not prevent default`);
    }
  });
  it("every dispatch branch resolves to a registered command", () => {
    for (const id of handledInMain) {
      assert.ok(registryIds.has(id), `handler dispatches unregistered command "${id}"`);
    }
  });
});

describe("library dispatch", () => {
  const deleteBlock = catalog.slice(
    catalog.indexOf("function wireLibraryDeleteKeys()"),
    catalog.indexOf("// ─── Rendering helpers"),
  );
  it("runs a handler for each registered library command", () => {
    for (const row of SHORTCUTS.filter((s) => s.scope === "library")) {
      let trashes = 0;
      const doc = { addEventListener: (_ev, fn) => { doc.keydown = fn; }, body: { dataset: {} } };
      vm.runInNewContext(deleteBlock + "\nwireLibraryDeleteKeys();", {
        document: doc,
        matchShortcut: (e, scope) => matchShortcut(e, scope, doc),
        _currentTrackId: "a",
        tracks: { a: {} },
        moveTrackToTrash: () => trashes++,
      });
      doc.keydown({ code: row.code, key: row.key, preventDefault() {} });
      assert.ok(trashes > 0, `dispatching "${row.id}" (${row.key}) ran no handler`);
    }
  });
  it("the library handler only dispatches registered commands", () => {
    const handled = new Set([...deleteBlock.matchAll(/!== "(\w+)"/g)].map((m) => m[1]));
    assert.ok(handled.size > 0, "library handler must gate on a command id");
    for (const id of handled) {
      assert.ok(registryIds.has(id), `library handler dispatches unregistered command "${id}"`);
    }
  });
});
