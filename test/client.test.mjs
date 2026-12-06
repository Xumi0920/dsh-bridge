import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const SOURCE = readFileSync(new URL("../client.js", import.meta.url), "utf8");

function loadEntry() {
  let entry;
  vm.runInNewContext(SOURCE, {
    window: { __ModuleLoader__: { load: (value) => { entry = value; } } },
  });
  assert.ok(entry, "client bundle must register a factory");
  assert.equal(entry.id, "dsh-bridge");
  return entry;
}

function loadPlugin(react) {
  return loadEntry().factory((specifier) => {
    assert.equal(specifier, "react");
    return react;
  });
}

const nullReact = {
  createElement: () => null,
  useState: () => [null, () => {}],
  useEffect: () => {},
  useSyncExternalStore: () => ({}),
};

test("client bundle registers the bundle-config slot under the package key", () => {
  const plugin = loadPlugin(nullReact);
  assert.deepEqual([...plugin.inject], ["slots"]);

  const registrations = [];
  const scope = {
    subscribe: () => () => {},
    getSnapshot: () => ({ status: "ready", value: {}, writable: true }),
    set: async () => true,
    unset: async () => true,
  };
  const configForms = {
    get: (id) => {
      assert.equal(id, "dsh-bridge");
      return scope;
    },
  };
  const ctx = {
    get: (name) => (name === "configForms" ? configForms : undefined),
    slots: {
      inject: (name, factory) => {
        assert.equal(name, "plugins.bundle.config");
        return factory();
      },
      register: (options, component) => {
        registrations.push({ options, component });
        return () => {};
      },
    },
  };

  plugin.apply(ctx);
  assert.equal(registrations.length, 1);
  assert.equal(registrations[0].options.name, "plugins.bundle.config");
  assert.equal(registrations[0].options.key, "dsh-bridge");
  assert.equal(registrations[0].options.inject().scope, scope);
});

test("client bundle still registers the slot when configForms is not ready yet", () => {
  const plugin = loadPlugin(nullReact);
  const scope = { subscribe: () => () => {}, getSnapshot: () => ({ status: "loading" }) };
  let calls = 0;
  let registered;
  const ctx = {
    get: (name) => {
      if (name !== "configForms") return undefined;
      calls += 1;
      return { get: () => (calls > 1 ? scope : undefined) };
    },
    slots: {
      inject: (_name, factory) => factory(),
      register: (options) => {
        registered = options;
        return () => {};
      },
    },
  };
  plugin.apply(ctx);
  assert.equal(registered.key, "dsh-bridge");
});

test("config form renders the secret key field and connection fields", () => {
  const react = {
    createElement: (type, props, ...children) => {
      if (typeof type === "function") return type({ ...(props || {}) });
      return { type, props: props || {}, children };
    },
    useState: (initial) => [initial, () => {}],
    useEffect: (effect) => effect(),
    useSyncExternalStore: (_subscribe, getSnapshot) => getSnapshot(),
  };
  const plugin = loadPlugin(react);

  let BridgeConfigPage;
  const ctx = {
    get: () => undefined,
    slots: {
      inject: (_name, factory) => factory(),
      register: (_options, component) => {
        BridgeConfigPage = component;
        return () => {};
      },
    },
  };
  plugin.apply(ctx);
  assert.equal(typeof BridgeConfigPage, "function");

  const snapshot = {
    status: "ready",
    value: { peer: "g16", sshHost: "g16", timeoutMs: 180000 },
    writable: true,
    user: {},
  };
  const scope = {
    subscribe: () => () => {},
    getSnapshot: () => snapshot,
    set: async () => true,
    unset: async () => true,
  };

  const tree = BridgeConfigPage({ scope });
  const text = JSON.stringify(tree, (_key, value) => (typeof value === "function" ? "[fn]" : value));
  assert.match(text, /dsh-bridge-api-key/);
  assert.match(text, /DEEPSEEK_API_KEY/);
  assert.match(text, /dsh-bridge-sshHost/);
  assert.match(text, /dsh-bridge-timeoutMs/);
});
