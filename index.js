import { spawn } from "node:child_process";

const DEFAULTS = {
  peer: "g16",
  sshHost: "g16",
  remoteWrapper: "C:\\dsh-bridge\\run-headless.ps1",
  remoteRepo: "G:\\DSH WORK",
  sshExe: "ssh",
  timeoutMs: 180000,
  maxOutputBytes: 65536,
};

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

function normalizeConfig(config = {}) {
  const cfg = { ...DEFAULTS, ...config };
  cfg.peer = String(cfg.peer || "peer").trim();
  cfg.sshHost = String(cfg.sshHost || "").trim();
  cfg.remoteWrapper = String(cfg.remoteWrapper || "").trim();
  cfg.remoteRepo = String(cfg.remoteRepo || "").trim();
  cfg.sshExe = String(cfg.sshExe || "ssh").trim();
  cfg.timeoutMs = clampInt(cfg.timeoutMs, 5000, 600000, 180000);
  cfg.maxOutputBytes = clampInt(cfg.maxOutputBytes, 1024, 1024 * 1024, 65536);

  if (!/^[A-Za-z0-9_.@:-]+$/.test(cfg.sshHost)) {
    throw new Error("invalid sshHost");
  }
  if (!cfg.remoteWrapper) throw new Error("remoteWrapper is required");
  return cfg;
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
      if (current.length >= maxOutputBytes) {
        truncated = true;
        return current;
      }
      const remaining = maxOutputBytes - current.length;
      if (chunk.length > remaining) {
        truncated = true;
        return current + chunk.slice(0, remaining);
      }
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
  try {
    return JSON.parse(text.slice(first, last + 1));
  } catch {
    return null;
  }
}

function createStatusTool(cfg) {
  return {
    name: "bridge_status",
    description:
      "Check the configured DSH bridge peer: SSH reachability, remote headless wrapper, repo, and DEEPSEEK_API_KEY state.",
    parameters: { type: "object", properties: {}, additionalProperties: false },
    output: {
      schema: { type: "object", additionalProperties: true },
      render: (_args, value) => [{ type: "text", text: JSON.stringify(value, null, 2) }],
    },
    async execute() {
      const started = Date.now();
      const repoArg = cfg.remoteRepo ? " -Repo " + psQuote(cfg.remoteRepo) : "";
      const remote = "powershell -NoProfile -ExecutionPolicy Bypass -File " + psQuote(cfg.remoteWrapper) + " -Status" + repoArg;
      const result = await runSsh(cfg, remote, { timeoutMs: Math.min(cfg.timeoutMs, 60000) });
      const base = {
        ok: false,
        peer: cfg.peer,
        sshHost: cfg.sshHost,
        ssh: "failed",
        durationMs: Date.now() - started,
      };
      if (result.timedOut) return { ...base, error: "ssh timeout" };
      if (result.code !== 0) {
        return {
          ...base,
          error: (result.stderr || result.stdout || "ssh failed").trim(),
          exitCode: result.code,
        };
      }
      const parsed = parseJsonObject(result.stdout);
      if (!parsed) {
        return {
          ...base,
          ssh: "ok",
          error: "invalid status output",
          raw: result.stdout.trim().slice(0, 2000),
        };
      }
      return { ...base, ok: true, ssh: "ok", ...parsed, durationMs: Date.now() - started };
    },
  };
}

function createRunTool(cfg) {
  return {
    name: "bridge_run",
    description:
      "Send one task to the configured peer DSH headless over SSH. The task is sent on stdin; returns exit code, stdout and stderr.",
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
      if (!task.trim()) {
        return { ok: false, error: "task is required", peer: cfg.peer };
      }
      if (task.length > 100000) {
        return { ok: false, error: "task is too large (max 100000 chars)", peer: cfg.peer };
      }
      if (args.sessionId && !/^[A-Za-z0-9._-]{1,128}$/.test(args.sessionId)) {
        return { ok: false, error: "invalid sessionId", peer: cfg.peer };
      }

      const parts = ["powershell -NoProfile -ExecutionPolicy Bypass -File " + psQuote(cfg.remoteWrapper)];
      if (cfg.remoteRepo) parts.push("-Repo", psQuote(cfg.remoteRepo));
      if (args.json) parts.push("-Json");
      if (args.sessionId) parts.push("-SessionId", psQuote(args.sessionId));
      const remote = parts.join(" ");
      const started = Date.now();
      const result = await runSsh(cfg, remote, {
        input: task,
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
        stdout: result.stdout,
        stderr: result.stderr,
      };
    },
  };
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
  try {
    tools = ctx.get("tools");
  } catch {
    tools = undefined;
  }
  if (!tools || typeof tools.register !== "function") {
    log(ctx, "warn", "tools service unavailable; bridge tools not registered");
    return;
  }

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
}
