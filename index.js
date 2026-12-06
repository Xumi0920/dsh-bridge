import { spawn } from "node:child_process";
import http from "node:http";
import { randomBytes } from "node:crypto";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import z from "@deepseek-ai/schemastery";

export const name = "dsh-bridge";
export const inject = ["tools", "settings"];

/**
 * Native DSH settings schema. The settings page renders these fields under
 * Plugins; values are Volatile references read with .get().
 */
export const Config = z.object({
  apiKey: z.string()
    .role("secret")
    .description("DeepSeek API key used by the peer headless. Stored in the DSH settings service.")
    .default("")
    .volatile(),
  peer: z.string().description("Display name of the peer.").default("g16").volatile(),
  sshHost: z.string().description("SSH host or MagicDNS name of the peer.").default("g16").volatile(),
  sshUser: z.string().description("Optional SSH user; empty = use ssh config.").default("").volatile(),
  sshIdentityFile: z.string().description("Optional SSH private key path; empty = use ssh config.").default("").volatile(),
  remoteWrapper: z.string().description("PowerShell headless wrapper path on the peer.").default("C:\\dsh-bridge\\run-headless.ps1").volatile(),
  remoteRepo: z.string().description("Peer DSH workspace path.").default("G:\\DSH WORK").volatile(),
  timeoutMs: z.number().step(1000).min(5000).max(600000).description("Task timeout in milliseconds.").default(180000).volatile(),
  maxOutputBytes: z.number().step(1024).min(1024).max(1048576).description("Maximum captured stdout/stderr bytes.").default(262144).volatile(),
  settingsPort: z.number().step(1).min(0).max(65535).description("Local fallback settings page port; 0 disables it.").default(8797).volatile(),
});

const DEFAULTS = {
  apiKey: "",
  peer: "g16",
  sshHost: "g16",
  remoteWrapper: "C:\\dsh-bridge\\run-headless.ps1",
  remoteRepo: "G:\\DSH WORK",
  sshExe: "ssh",
  sshUser: "",
  sshIdentityFile: "",
  timeoutMs: 180000,
  maxOutputBytes: 262144,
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

function readValue(value, fallback) {
  const raw = value && typeof value.get === "function" ? value.get() : value;
  if (raw === undefined || raw === null || raw === "") return fallback;
  return raw;
}

function getConfigApiKey(config) {
  if (!config) return "";
  const raw = config.apiKey && typeof config.apiKey.get === "function" ? config.apiKey.get() : config.apiKey;
  return typeof raw === "string" ? raw.trim() : "";
}

function normalizeConfig(config = {}) {
  const cfg = { ...DEFAULTS };
  cfg.peer = String(readValue(config.peer, DEFAULTS.peer) || "peer").trim();
  cfg.sshHost = String(readValue(config.sshHost, DEFAULTS.sshHost) || "").trim();
  cfg.remoteWrapper = String(readValue(config.remoteWrapper, DEFAULTS.remoteWrapper) || "").trim();
  cfg.remoteRepo = String(readValue(config.remoteRepo, DEFAULTS.remoteRepo) || "").trim();
  cfg.sshExe = String(readValue(config.sshExe, DEFAULTS.sshExe) || "ssh").trim();
  cfg.sshUser = String(readValue(config.sshUser, DEFAULTS.sshUser) || "").trim();
  cfg.sshIdentityFile = String(readValue(config.sshIdentityFile, DEFAULTS.sshIdentityFile) || "").trim();
  cfg.timeoutMs = clampInt(readValue(config.timeoutMs, DEFAULTS.timeoutMs), 5000, 600000, 180000);
  cfg.maxOutputBytes = clampInt(readValue(config.maxOutputBytes, DEFAULTS.maxOutputBytes), 1024, 1024 * 1024, 262144);
  cfg.settingsPort = clampInt(readValue(config.settingsPort, DEFAULTS.settingsPort), 0, 65535, 8797);
  cfg.secretPath = String(readValue(config.secretPath, join(homedir(), ".dsh", "dsh-bridge", "secret.json")));

  if (!/^[A-Za-z0-9_.@:-]+$/.test(cfg.sshHost)) throw new Error("invalid sshHost");
  if (cfg.sshUser && !/^[A-Za-z0-9_.-]+$/.test(cfg.sshUser)) throw new Error("invalid sshUser");
  if (!cfg.remoteWrapper) throw new Error("remoteWrapper is required");
  return cfg;
}

function readApiKey(cfg, config) {
  const fromSettings = getConfigApiKey(config);
  if (fromSettings) return fromSettings;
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
    const target = cfg.sshUser ? cfg.sshUser + "@" + cfg.sshHost : cfg.sshHost;
    const args = [
      "-o", "BatchMode=yes",
      "-o", "StrictHostKeyChecking=accept-new",
      "-o", "ConnectTimeout=10",
      "-o", "ServerAliveInterval=15",
      "-o", "ServerAliveCountMax=3",
    ];
    if (cfg.sshIdentityFile) {
      args.push("-i", cfg.sshIdentityFile, "-o", "IdentitiesOnly=yes");
    }
    args.push(target, remoteCommand);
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

async function statusImpl(config) {
  const started = Date.now();
  let cfg;
  try {
    cfg = normalizeConfig(config);
  } catch (error) {
    return {
      ok: false,
      peer: "",
      sshHost: "",
      ssh: "failed",
      localCredential: "missing",
      credential: "missing",
      error: String(error?.message || error),
      durationMs: Date.now() - started,
    };
  }
  const localKey = readApiKey(cfg, config);
  const keySource = getConfigApiKey(config) ? "settings" : (localKey ? "plugin-local" : "missing");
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

  if (result.timedOut) return { ...base, credential: keySource, error: "ssh timeout" };
  if (result.code !== 0) {
    return {
      ...base,
      credential: keySource,
      error: (result.stderr || result.stdout || "ssh failed").trim(),
      exitCode: result.code,
    };
  }

  const parsed = parseJsonObject(result.stdout);
  if (!parsed) {
    return { ...base, ssh: "ok", credential: keySource, error: "invalid status output", raw: result.stdout.trim().slice(0, 2000) };
  }

  const peerCredential = parsed.credential === "present" ? "present" : "missing";
  const credential = localKey ? keySource : (peerCredential === "present" ? "peer-env" : "missing");
  return {
    ...base,
    ok: true,
    ssh: "ok",
    ...parsed,
    credential,
    keySource,
    peerCredential,
    durationMs: Date.now() - started,
  };
}

async function runImpl(config, args) {
  const started = Date.now();
  let cfg;
  try {
    cfg = normalizeConfig(config);
  } catch (error) {
    return {
      ok: false,
      peer: "",
      sshHost: "",
      exitCode: -1,
      timedOut: false,
      truncated: false,
      durationMs: Date.now() - started,
      credentialSource: "missing",
      stdout: "",
      stderr: "",
      error: String(error?.message || error),
    };
  }
  const localKey = readApiKey(cfg, config);
  const keySource = getConfigApiKey(config) ? "settings" : (localKey ? "plugin-local" : "missing");
  const payload = { task: args.task };
  if (args.json) payload.json = true;
  if (args.sessionId) payload.sessionId = args.sessionId;
  if (localKey) payload.apiKey = localKey;

  const parts = ["powershell -NoProfile -ExecutionPolicy Bypass -File " + psQuote(cfg.remoteWrapper)];
  if (cfg.remoteRepo) parts.push("-Repo", psQuote(cfg.remoteRepo));
  parts.push("-Protocol", "json");

  const startedSsh = Date.now();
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
    durationMs: Date.now() - startedSsh,
    credentialSource: localKey ? keySource : "peer-env-or-missing",
    stdout: result.stdout,
    stderr: result.stderr,
  };
}

function createStatusTool(config) {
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
      return statusImpl(config);
    },
  };
}

function createRunTool(config) {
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
      const peer = String(readValue(config.peer, ""));
      if (!task.trim()) return { ok: false, error: "task is required", peer };
      if (task.length > 100000) return { ok: false, error: "task is too large (max 100000 chars)", peer };
      if (args.sessionId && !/^[A-Za-z0-9._-]{1,128}$/.test(args.sessionId)) {
        return { ok: false, error: "invalid sessionId", peer };
      }
      return runImpl(config, { ...args, task });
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


function startSettingsServer(ctx, cfg, config) {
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
          hasKey: Boolean(readApiKey(cfg, config)),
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
        const status = await statusImpl(config);
        sendJson(res, 200, status);
        return;
      }

      if (req.method === "POST" && pathname === "/dsh-bridge/run") {
        const raw = await readBody(req, 200000);
        let payload;
        try { payload = JSON.parse(raw || "{}"); } catch { sendJson(res, 400, { ok: false, error: "invalid json" }); return; }
        const task = typeof payload.task === "string" ? payload.task.trim() : "";
        if (!task) { sendJson(res, 400, { ok: false, error: "task is required" }); return; }
        if (task.length > 100000) { sendJson(res, 400, { ok: false, error: "task is too large (max 100000 chars)" }); return; }
        const sessionId = typeof payload.sessionId === "string" ? payload.sessionId : "";
        if (sessionId && !/^[A-Za-z0-9._-]{1,128}$/.test(sessionId)) { sendJson(res, 400, { ok: false, error: "invalid sessionId" }); return; }
        const timeoutMs = Number(payload.timeoutMs) > 0 ? Number(payload.timeoutMs) : undefined;
        const result = await runImpl(config, { task, json: payload.json === true, sessionId: sessionId || undefined, timeoutMs });
        sendJson(res, 200, result);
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
  let bootCfg;
  try {
    bootCfg = normalizeConfig(config);
  } catch (error) {
    log(ctx, "error", "invalid config: " + String(error?.message || error));
    return;
  }

  let tools;
  try { tools = ctx.get("tools"); } catch { tools = undefined; }

  if (tools && typeof tools.register === "function") {
    const disposers = [];
    try {
      disposers.push(tools.register(createStatusTool(config)));
      disposers.push(tools.register(createRunTool(config)));
      log(ctx, "info", "registered bridge_status and bridge_run for peer " + bootCfg.peer + " (" + bootCfg.sshHost + ")");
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

  try {
    if (bootCfg.settingsPort > 0) startSettingsServer(ctx, bootCfg, config);
  } catch (error) {
    log(ctx, "warn", "settings server failed to start: " + String(error?.message || error));
  }
}
