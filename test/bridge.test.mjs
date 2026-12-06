import test from "node:test";
import assert from "node:assert/strict";
import { apply } from "../index.js";

function fakeContext() {
  const defs = [];
  const ctx = {
    get(name) {
      if (name !== "tools") return undefined;
      return {
        register(def) {
          defs.push(def);
          return () => {};
        },
      };
    },
    effect(fn) { fn(); },
    logger: { info() {}, warn() {}, error() {} },
  };
  return { ctx, defs };
}

test("registers bridge tools", () => {
  const { ctx, defs } = fakeContext();
  apply(ctx, { sshHost: "g16", remoteWrapper: "C:\\dsh-bridge\\run-headless.ps1", settingsPort: 0 });
  assert.deepEqual(defs.map((d) => d.name), ["bridge_status", "bridge_run"]);
});

test("bridge_run rejects empty task", async () => {
  const { ctx, defs } = fakeContext();
  apply(ctx, { sshHost: "g16", remoteWrapper: "C:\\dsh-bridge\\run-headless.ps1", settingsPort: 0 });
  const run = defs.find((d) => d.name === "bridge_run");
  const result = await run.execute({ task: "  " });
  assert.equal(result.ok, false);
  assert.match(result.error, /task is required/);
});
