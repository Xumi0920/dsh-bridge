import { spawn } from "node:child_process";
import http from "node:http";
import { randomBytes } from "node:crypto";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";

const DEFAULTS = {
  peer: "g16",
  sshHost: "g16",
  remoteWrapper: "C:\\dsh-bridge\\run-headless.ps1",
  remoteRepo: "G:\\DSH WORK",
  sshExe: "ssh",
  timeoutMs: 180000,
  maxOutputBytes: 65536,
  settingsPort: 8797,
  secretPath: "",
};

const SETTINGS_HTML = (() => {
  try {
    return readFileSync(new URL("./settings.html", import.meta.url), "utf8");
  } catch {
    return "<!doctype html><meta charset=\"utf-8\"><h1>DSH Bridge</h1><p>settings.html missing</p>";
  }
})();

function log(ctx, level, message) {
  try {
    const logger = ctx?.logger;
    if (logger && typeof logger[level] === "function") logger[level]("dsh-bridge: " + message);
    else if (level === "warn" || level === "error") console.warn("dsh-bridge: " + message);
  } catch {}
}

function clampInt(value, min, max, fallback) {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, Math.floor(n)));
}

function escapeHtml(value) {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function normalizeConfig(config = {}) {
  const cfg = { ...DEFAULTS, ...config };
  cfg.peer = String(cfg.peer || "peer").trim();
  cfg.sshHost = String(cfg.sshHost || "").trim();
  cfg.remoteWrapper = String(cfg.remoteWrapper || "").trim();
  cfg.remoteRepo = String(cfg.remoteRepo || "").trim();
  cfg.sshExe = String(cfg.sshExe || "ssh").trim();
  cfg.timeoutMs = clampInt(cfg.timeoutMs, 5000, 600000, 180000);
  cfg.maxOutputBytes = clampInt(cfg.maxOutputBytes, 1024, 1024 * 1024, 65536);
  cfg.settingsPort = clampInt(cfg.settingsPort, 0, 65535, 8797);
  cfg.secretPath = String(cfg.secretPath || join(homedir(), ".dsh", "dsh-bridge", "secret.json"));

  if (!/^[A-Za-z0-9_.@:-]+$/.test(cfg.sshHost)) throw new Error("invalid sshHost");
  if (!cfg.remoteWrapper) throw new Error("remoteWrapper is required");
  return cfg;
}

function readApiKey(cfg) {
  try {
    const payload = JSON.parse(readFileSync(cfg.secretPath, "utf8"));
    return typeof payload.apiKey === "string" ? payload.apiKey.trim() : "";
  } catch {
    return "";
  }
}

function saveApiKey(cfg, apiKey) {
  mkdirSync(dirname(cfg.secretPath), { recursive: true });
  writeFileSync(cfg.secretPath, JSON.stringify({ apiKey }, null, 2) + "\n", {
    encoding: "utf8",
    mode: 0o600,
  });
}

function clearApiKey(cfg) {
  try { rmSync(cfg.secretPath, { force: true }); } catch {}
}

function psQuote(value) {
  return '"' + String(value).replace(/"/g, '\\"') + '"';
}

function runSsh(cfg, remoteCommand, options = {}) {
  const input = typeof options.input === "string" ? options.input : "";
  const timeoutMs = clampInt(options.timeoutMs, 1000, 600000, cfg.timeoutMs);
  const maxOutputBytes = clampInt(options.maxOutputBytes, 1024, 1024 * 1024, cfg.maxOutputBytes);

  return new Promise((resolve) => {
    const args = [
      "-o", "BatchMode=yes",
      "-o", "ConnectTimeout=10",
      "-o", "ServerAliveInterval=15",
      "-o", "ServerAliveCountMax=3",
      cfg.sshHost,
      remoteCommand,
    ];
    let child;
    try {
      child = spawn(cfg.sshExe, args, { windowsHide: true });
    } catch (error) {
      resolve({ code: -1, stdout: "", stderr: String(error?.message || error), timedOut: false, truncated: false });
      return;
    }

    let stdout = "";
    let stderr = "";
    let truncated = false;
    let timedOut = false;
    let settled = false;

    const append = (current, chunk) => {
      if (current.length >= maxOutputBytes) { truncated = true; return current; }
      const remaining = maxOutputBytes - current.length;
      if (chunk.length > remaining) { truncated = true; return current + chunk.slice(0, remaining); }
      return current + chunk;
    };

    const timer = setTimeout(() => {
      timedOut = true;
      try { child.kill(); } catch {}
    }, timeoutMs);

    const finish = (code) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve({ code, stdout, stderr, timedOut, truncated });
    };

    child.stdout.on("data", (data) => { stdout = append(stdout, data.toString("utf8")); });
    child.stderr.on("data", (data) => { stderr = append(stderr, data.toString("utf8")); });
    child.on("error", (error) => {
      stderr = append(stderr, String(error?.message || error));
      finish(-1);
    });
    child.on("close", (code) => finish(code ?? -1));
    child.stdin.on("error", () => {});
    try {
      if (input) child.stdin.write(input, "utf8");
      child.stdin.end();
    } catch {}
  });
}

function parseJsonObject(text) {
  const first = text.indexOf("{");
  const last = text.lastIndexOf("}");
  if (first < 0 || last <= first) return null;
  try { return JSON.parse(text.slice(first, last + 1)); } catch { return null; }
}

async function statusImpl(cfg) {
  const started = Date.now();
  const localKey = readApiKey(cfg);
  const repoArg = cfg.remoteRepo ? " -Repo " + psQuote(cfg.remoteRepo) : "";
  const remote = "powershell -NoProfile -ExecutionPolicy Bypass -File " + psQuote(cfg.remoteWrapper) + " -Status" + repoArg;
  const result = await runSsh(cfg, remote, { timeoutMs: Math.min(cfg.timeoutMs, 60000) });
  const base = {
    ok: false,
    peer: cfg.peer,
    sshHost: cfg.sshHost,
    ssh: "failed",
    localCredential: localKey ? "present" : "missing",
    durationMs: Date.now() - started,
  };

  if (result.timedOut) return { ...base, credential: localKey ? "plugin" : "unknown", error: "ssh timeout" };
  if (result.code !== 0) {
    return {
      ...base,
      credential: localKey ? "plugin" : "unknown",
      error: (result.stderr || result.stdout || "ssh failed").trim(),
      exitCode: result.code,
    };
  }

  const parsed = parseJsonObject(result.stdout);
  if (!parsed) {
    return { ...base, ssh: "ok", credential: localKey ? "plugin" : "unknown", error: "invalid status output", raw: result.stdout.trim().slice(0, 2000) };
  }

  const peerCredential = parsed.credential === "present" ? "present" : "missing";
  const credential = localKey ? "plugin" : (peerCredential === "present" ? "peer-env" : "missing");
  return {
    ...base,
    ok: true,
    ssh: "ok",
    ...parsed,
    credential,
    peerCredential,
    durationMs: Date.now() - started,
  };
}

async function runImpl(cfg, args) {
  const localKey = readApiKey(cfg);
  const payload = { task: args.task };
  if (args.json) payload.json = true;
  if (args.sessionId) payload.sessionId = args.sessionId;
  if (localKey) payload.apiKey = localKey;

  const parts = ["powershell -NoProfile -ExecutionPolicy Bypass -File " + psQuote(cfg.remoteWrapper)];
  if (cfg.remoteRepo) parts.push("-Repo", psQuote(cfg.remoteRepo));
  parts.push("-Protocol", "json");

  const started = Date.now();
  const result = await runSsh(cfg, parts.join(" "), {
    input: JSON.stringify(payload),
    timeoutMs: args.timeoutMs || cfg.timeoutMs,
  });

  return {
    ok: result.code === 0 && !result.timedOut,
    peer: cfg.peer,
    sshHost: cfg.sshHost,
    exitCode: result.code,
    timedOut: result.timedOut,
    truncated: result.truncated,
    durationMs: Date.now() - started,
    credentialSource: localKey ? "plugin" : "peer-env-or-missing",
    stdout: result.stdout,
    stderr: result.stderr,
  };
}

function createStatusTool(cfg) {
  return {
    name: "bridge_status",
    description:
      "Check the configured DSH bridge peer: SSH reachability, remote headless wrapper, repo, and API-key state.",
    parameters: { type: "object", properties: {}, additionalProperties: false },
    output: {
      schema: { type: "object", additionalProperties: true },
      render: (_args, value) => [{ type: "text", text: JSON.stringify(value, null, 2) }],
    },
    async execute() {
      return statusImpl(cfg);
    },
  };
}

function createRunTool(cfg) {
  return {
    name: "bridge_run",
    description:
      "Send one task to the configured peer DSH headless over SSH. The task and the locally stored key are sent on stdin.",
    parameters: {
      type: "object",
      properties: {
        task: { type: "string", description: "Task text to execute in the peer DSH workspace." },
        json: { type: "boolean", description: "Pass --json to the headless profile." },
        sessionId: { type: "string", description: "Optional headless session id to continue." },
        timeoutMs: { type: "integer", description: "Optional timeout in milliseconds (5s-10min)." },
      },
      required: ["task"],
      additionalProperties: false,
    },
    output: {
      schema: { type: "object", additionalProperties: true },
      render: (_args, value) => [{ type: "text", text: JSON.stringify(value, null, 2) }],
    },
    async execute(args = {}) {
      const task = typeof args.task === "string" ? args.task : "";
      if (!task.trim()) return { ok: false, error: "task is required", peer: cfg.peer };
      if (task.length > 100000) return { ok: false, error: "task is too large (max 100000 chars)", peer: cfg.peer };
      if (args.sessionId && !/^[A-Za-z0-9._-]{1,128}$/.test(args.sessionId)) {
        return { ok: false, error: "invalid sessionId", peer: cfg.peer };
      }
      return runImpl(cfg, { ...args, task });
    },
  };
}

function sendJson(res, statusCode, value) {
  const body = JSON.stringify(value);
  res.writeHead(statusCode, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "Content-Length": Buffer.byteLength(body),
  });
  res.end(body);
}

function readBody(req, limit = 16384) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > limit) {
        reject(new Error("body too large"));
        try { req.destroy(); } catch {}
        return;
      }
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    });
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}

function registerWebRoutes(ctx, cfg) {
  let web;
  try { web = ctx.get("webServer"); } catch { web = undefined; }
  if (!web || typeof web.register !== "function") {
    log(ctx, "warn", "webServer unavailable; native settings tab routes disabled");
    return;
  }

  const add = (path, handler) => {
    try {
      if (typeof ctx.effect === "function") {
        ctx.effect(() => web.register({ kind: "exact", path, handler }), "dsh-bridge: " + path);
      } else {
        web.register({ kind: "exact", path, handler });
      }
    } catch (error) {
      log(ctx, "warn", "route " + path + " failed: " + String(error?.message || error));
    }
  };

  add("/dsh-bridge/api/status", async (req, res) => {
    if ((req.method || "GET").toUpperCase() !== "GET") {
      sendJson(res, 405, { ok: false, error: "GET only" });
      return;
    }
    sendJson(res, 200, {
      ok: true,
      peer: cfg.peer,
      hasKey: Boolean(readApiKey(cfg)),
      settingsPort: cfg.settingsPort,
    });
  });

  add("/dsh-bridge/api/key", async (req, res) => {
    if (req.method === "POST") {
      try {
        const raw = await readBody(req);
        const payload = JSON.parse(raw || "{}");
        const apiKey = typeof payload.key === "string" ? payload.key.trim() : "";
        if (apiKey.length < 8 || apiKey.length > 512) {
          sendJson(res, 400, { ok: false, error: "key length must be 8-512" });
          return;
        }
        saveApiKey(cfg, apiKey);
        sendJson(res, 200, { ok: true, configured: true });
      } catch (error) {
        sendJson(res, 400, { ok: false, error: String(error?.message || error) });
      }
      return;
    }
    if (req.method === "DELETE") {
      clearApiKey(cfg);
      sendJson(res, 200, { ok: true, configured: false });
      return;
    }
    sendJson(res, 405, { ok: false, error: "POST or DELETE only" });
  });

  add("/dsh-bridge/api/test", async (req, res) => {
    if (req.method !== "POST") {
      sendJson(res, 405, { ok: false, error: "POST only" });
      return;
    }
    try {
      const status = await statusImpl(cfg);
      sendJson(res, 200, status);
    } catch (error) {
      sendJson(res, 500, { ok: false, error: String(error?.message || error) });
    }
  });
}

function startSettingsServer(ctx, cfg) {
  if (!cfg.settingsPort) return null;
  const token = randomBytes(16).toString("hex");
  const html = SETTINGS_HTML
    .replaceAll("__TOKEN__", token)
    .replaceAll("__PEER__", escapeHtml(cfg.peer))
    .replaceAll("__PORT__", String(cfg.settingsPort));

  const server = http.createServer(async (req, res) => {
    try {
      const pathname = new URL(req.url || "/", "http://127.0.0.1").pathname;

      if (req.method === "GET" && pathname === "/dsh-bridge/settings") {
        res.writeHead(200, {
          "Content-Type": "text/html; charset=utf-8",
          "Cache-Control": "no-store",
          "Content-Length": Buffer.byteLength(html),
        });
        res.end(html);
        return;
      }

      if (req.method === "GET" && pathname === "/dsh-bridge/status") {
        sendJson(res, 200, {
          ok: true,
          peer: cfg.peer,
          hasKey: Boolean(readApiKey(cfg)),
          settingsPort: cfg.settingsPort,
        });
        return;
      }

      const authorized = req.headers["x-bridge-token"] === token;
      if (!authorized) { sendJson(res, 401, { ok: false, error: "unauthorized" }); return; }

      if (req.method === "POST" && pathname === "/dsh-bridge/key") {
        const raw = await readBody(req);
        let payload;
        try { payload = JSON.parse(raw || "{}"); } catch { sendJson(res, 400, { ok: false, error: "invalid json" }); return; }
        const apiKey = typeof payload.key === "string" ? payload.key.trim() : "";
        if (apiKey.length < 8 || apiKey.length > 512) { sendJson(res, 400, { ok: false, error: "key length must be 8-512" }); return; }
        saveApiKey(cfg, apiKey);
        sendJson(res, 200, { ok: true, configured: true });
        return;
      }

      if (req.method === "DELETE" && pathname === "/dsh-bridge/key") {
        clearApiKey(cfg);
        sendJson(res, 200, { ok: true, configured: false });
        return;
      }

      if (req.method === "POST" && pathname === "/dsh-bridge/test") {
        const status = await statusImpl(cfg);
        sendJson(res, 200, status);
        return;
      }

      sendJson(res, 404, { ok: false, error: "not found" });
    } catch (error) {
      sendJson(res, 500, { ok: false, error: String(error?.message || error) });
    }
  });

  server.on("error", (error) => log(ctx, "warn", "settings server error: " + String(error?.message || error)));
  server.listen(cfg.settingsPort, "127.0.0.1", () => {
    log(ctx, "info", "settings page: http://127.0.0.1:" + cfg.settingsPort + "/dsh-bridge/settings");
  });

  if (typeof ctx.effect === "function") {
    ctx.effect(() => () => { try { server.close(); } catch {} });
  }
  return server;
}

export function apply(ctx, config = {}) {
  let cfg;
  try {
    cfg = normalizeConfig(config);
  } catch (error) {
    log(ctx, "error", "invalid config: " + String(error?.message || error));
    return;
  }

  let tools;
  try { tools = ctx.get("tools"); } catch { tools = undefined; }

  if (tools && typeof tools.register === "function") {
    const disposers = [];
    try {
      disposers.push(tools.register(createStatusTool(cfg)));
      disposers.push(tools.register(createRunTool(cfg)));
      log(ctx, "info", "registered bridge_status and bridge_run for peer " + cfg.peer + " (" + cfg.sshHost + ")");
    } catch (error) {
      log(ctx, "warn", "tool registration failed: " + String(error?.message || error));
    }
    if (typeof ctx.effect === "function") {
      ctx.effect(() => () => {
        for (const dispose of disposers) {
          try { if (typeof dispose === "function") dispose(); } catch {}
        }
      });
    }
  } else {
    log(ctx, "warn", "tools service unavailable; bridge tools not registered");
  }

  registerWebRoutes(ctx, cfg);

  try {
    if (cfg.settingsPort > 0) startSettingsServer(ctx, cfg);
  } catch (error) {
    log(ctx, "warn", "settings server failed to start: " + String(error?.message || error));
  }
}
