# dsh-bridge

Symmetric DSH bridge over SSH/Tailscale. It exposes two agent tools:

- `bridge_status` — check SSH, remote wrapper, repo, DSH CLI, and key state.
- `bridge_run` — send one task to the peer DSH headless and return stdout/stderr/exit code.

The same plugin can be installed on both machines:

- AS78 (home): `peer: g16`
- G16 (company): `peer: as78`

## Native settings (v0.3)

The **API key** is the only native setting: it is declared as a volatile
`apiKey` field with `role('secret')` in the plugin's exported `Config` schema.
The plugin's client half registers the bundle-configuration slot on its own
detail page, so the form lives on:

```text
左侧「插件」→ 已安装 → dsh-bridge → 详情页顶部「DSH Bridge」配置区
```

This is the Plugins page, **not** Settings → Built-in plugins. The bundle
configuration slot passes no `form` prop to a bundle-level page, so the plugin
owns its `ctx.configForms.get('dsh-bridge')` scope directly; this is why the
form only appears after the plugin's `client.js` is loaded.

The key is stored by the DSH settings service and is not returned by form
responses. The plugin reads the live `.get()` value on every call, so a saved
key applies without a restart. The form deliberately exposes **only** the key:
`peer`, `sshHost`, `sshUser`, `sshIdentityFile`, `remoteWrapper`, `remoteRepo`,
`timeoutMs`, `maxOutputBytes`, and `settingsPort` are deployment configuration,
not user settings, and live in `cordis.patch.yml`. Keeping them out of the
settings document prevents a key save from overwriting the peer's connection
values with schema defaults.

If the form is still absent after installing or upgrading the package, fully
quit and restart DSH (a plugin toggle may not rebuild the browser bundle). If
no native key is configured, the plugin falls back to its local secret file at
`~/.dsh/dsh-bridge/secret.json`. The local fallback page
`http://127.0.0.1:8797/dsh-bridge/settings` is still available when
`settingsPort` is non-zero, but it is not required.

## Requirements

- DSH desktop app on both sides.
- SSH key login from the local machine to the peer.
- Peer-side OpenSSH Server.
- Peer-side DSH headless wrapper (included in `remote/`).

## Install

Add the package to the target DSH profile:

```json
{
  "dependencies": {
    "dsh-bridge": "link:G:/DSH/TS/dsh-bridge"
  },
  "dsh": {
    "profile": {
      "bundles": ["dsh-bridge"]
    }
  }
}
```

Install plugin dependencies and profile links:

```powershell
cd "G:/DSH/TS/dsh-bridge"
npx --yes pnpm install

cd "$env:USERPROFILE\.dsh\profiles\desktop"
npx --yes pnpm install
```

Then reload the plugin or restart DSH. The plugin exports
`inject = ["tools", "settings"]`, so Cordis waits for both services before
registering tools and the native settings schema.

If the peer clones this repo from GitHub, use the clone path instead:

```json
"dsh-bridge": "link:C:/Users/lzyof/dsh-bridge"
```

## Configure

Use the plugin detail page for the secret key:

- `apiKey` — native settings key (secret, write-only)

Deployment fields live in the bundle's `cordis.patch.yml` (or a profile patch
override), not in the native form:

- `peer` / `sshHost` / `sshUser` / `sshIdentityFile`
- `remoteWrapper` / `remoteRepo`
- `timeoutMs` / `maxOutputBytes` (default 262144)
- `settingsPort` (0 disables the local fallback page)

For the G16 side use:

```yaml
peer: as78
sshHost: as78.tail36f1dc.ts.net
sshUser: Antia
sshIdentityFile: 'C:\Users\lzyof\.ssh\as78_ed25519'
remoteWrapper: 'C:\Users\Antia\dsh-bridge\run-headless.ps1'
remoteRepo: 'G:\DSH\TS'
```

For the AS78 side use:

```yaml
peer: g16
sshHost: g16
remoteWrapper: 'C:\dsh-bridge\run-headless.ps1'
remoteRepo: 'G:\DSH WORK'
```

`remoteRepo` is the **peer's** workspace, not the local one. A wrong value here
is the most common cause of a peer that answers `-Status` but fails every task.

## Diagnostics

When the local fallback server is enabled, it exposes a token-guarded
diagnostic surface (the token is embedded in the settings page HTML):

- `GET /dsh-bridge/status` — local key presence and peer name (no token).
- `POST /dsh-bridge/test` — run the peer status through this plugin.
- `POST /dsh-bridge/run` — run one headless task through this plugin; body
  `{"task":"...","json":true,"sessionId":"...","timeoutMs":180000}`.

These endpoints are bound to `127.0.0.1` and require the `x-bridge-token`
header. They are for diagnosis only; the agent tools remain the normal path.

## Peer wrapper

On the peer, from the cloned repo:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\remote\install-remote.ps1
```

The wrapper supports raw stdin and the JSON protocol used by the plugin:

```powershell
'{"task":"回复 OK","apiKey":"sk-..."}' | C:\dsh-bridge\run-headless.ps1 -Protocol json
```

## Security

- The native key is stored by the DSH settings service and hidden from form responses.
- No keys are committed to this repository.
- Tasks and keys travel over SSH stdin, not command-line arguments.
- Output is capped and timeouts are enforced.
- Prefer a dedicated, revocable DeepSeek API key.
- Use Tailscale ACLs to restrict peer access.
- Disable SSH password authentication after key login is verified.

## Limitations

- Windows peer only (the remote wrapper is PowerShell).
- The plugin does not install OpenSSH or bypass UAC.
- Headless shell tools may be unavailable in some Windows headless environments; model-only bridge calls still work.
- Reverse use requires an SSH server on the other side.
