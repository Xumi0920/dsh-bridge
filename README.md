# dsh-bridge

Symmetric DSH bridge over SSH/Tailscale. It exposes two agent tools:

- `bridge_status` — check SSH, remote wrapper, repo, DSH CLI, and key state.
- `bridge_run` — send one task to the peer DSH headless and return stdout/stderr/exit code.

The same plugin can be installed on both machines:

- AS78 (home): `peer: g16`
- G16 (company): `peer: as78`

## Native settings (v0.3)

The key and all connection fields are declared in the plugin's exported
`Config` schema. Open the plugin detail page and use the native configuration
section there:

```text
左侧「插件」→ 已安装 → dsh-bridge → 配置区
```

This is the Plugins page, not Settings → Built-in plugins. The configuration
section renders between the plugin description and its row list.

The API key field uses `role('secret')`; it is stored by the DSH settings
service and is not returned by form responses. The plugin reads the live
`.get()` value on every call.

If no native key is configured, the plugin falls back to its local secret
file at `~/.dsh/dsh-bridge/secret.json`. The local fallback page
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

Edit the dsh-bridge entry in the DSH Plugins page. The fields are:

- `apiKey` — native settings key (secret)
- `peer` / `sshHost` / `sshUser` / `sshIdentityFile`
- `remoteWrapper` / `remoteRepo`
- `timeoutMs` / `maxOutputBytes` (default 262144)
- `settingsPort` (0 disables the local fallback page)

For the G16 side use:

```yaml
peer: as78
sshHost: as78
remoteWrapper: 'C:\Users\Antia\dsh-bridge\run-headless.ps1'
remoteRepo: 'G:\DSH TS'
```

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
