# dsh-bridge

Symmetric DSH bridge over SSH/Tailscale. It exposes two agent tools:

- `bridge_status` — check SSH, remote wrapper, repo, DSH CLI, and key state.
- `bridge_run` — send one task to the peer DSH headless and return stdout/stderr/exit code.

The same plugin can be installed on both machines:

- AS78 (home): `peer: g16`
- G16 (company): `peer: as78`

## Key settings (v0.2)

The plugin now owns the peer API key, so you do not have to edit Windows
environment variables on the peer.

1. Open **DSH Settings -> Plugins -> DSH Bridge**.
   The local fallback page is also available at
   `http://127.0.0.1:8797/dsh-bridge/settings`.

2. Paste the DeepSeek API key and click **保存**.
3. Use **测试连接** to check SSH and credential state.
4. **清除** removes the local key.

How it works:

- The key is stored only on the machine where you entered it, at
  `~/.dsh/dsh-bridge/secret.json` (user-profile ACL, mode 0600).
- It is never written to Git, `cordis.patch.yml`, logs, or tool output.
- `bridge_run` sends `{task, apiKey, ...}` over SSH stdin.
- The remote wrapper sets `DEEPSEEK_API_KEY` only for that child process.
  It does not persist the key to the peer's user environment.
- If no plugin key is configured, the wrapper falls back to the peer's
  `DEEPSEEK_API_KEY` environment variable.

For bidirectional use, enter the key in the plugin settings page on each
side: AS78 for G16, G16 for AS78. The same key can be used on both.

## Requirements

- DSH desktop app on both sides.
- SSH key login from the local machine to the peer.
- Peer-side OpenSSH Server.
- Peer-side DSH headless wrapper (included in `remote/`).

## Install the plugin

Add the package to the target DSH profile, for example:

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

Then install and restart/reload DSH:

```powershell
cd "$env:USERPROFILE\.dsh\profiles\desktop"
npx --yes pnpm install
```

If the peer clones this repo from GitHub, use the clone path instead:

```json
"dsh-bridge": "link:C:/Users/lzyof/dsh-bridge"
```

## Configure

Edit `cordis.patch.yml` in this package:

```yaml
- insert:
    - id: dsh-bridge
      name: 'dsh-bridge'
      config:
        peer: g16
        sshHost: g16
        remoteWrapper: 'C:\dsh-bridge\run-headless.ps1'
        remoteRepo: 'G:\DSH WORK'
        timeoutMs: 180000
        maxOutputBytes: 65536
        settingsPort: 8797
```

For the G16 side, point at AS78's wrapper and workspace, for example:

```yaml
peer: as78
sshHost: as78
remoteWrapper: 'C:\Users\Antia\dsh-bridge\run-headless.ps1'
remoteRepo: 'G:\DSH\TS'
```

The sidebar button uses `http://127.0.0.1:8797`; if you change
`settingsPort`, update `client.js` too.

## Install the peer wrapper

On the peer, from the cloned repo:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\remote\install-remote.ps1
```

This copies `run-headless.ps1` to `C:\dsh-bridge\run-headless.ps1`.
If the peer cannot write `C:\`, install to a user path and point
`remoteWrapper` there.

The wrapper supports:

```powershell
# status JSON
C:\dsh-bridge\run-headless.ps1 -Status

# raw task from stdin (uses peer env key if no JSON key)
"回复 OK" | C:\dsh-bridge\run-headless.ps1

# plugin protocol: JSON with optional apiKey
'{"task":"回复 OK","apiKey":"sk-..."}' | C:\dsh-bridge\run-headless.ps1 -Protocol json
```

## Agent examples

```text
bridge_status()
```

```text
bridge_run(task="检查当前仓库，跑测试，只报告失败项", json=true)
```

## Security

- No keys or private keys are committed to this repository.
- The settings server binds to `127.0.0.1` only and requires a per-process
  token for write routes.
- The key is masked in the settings page and never returned by status.
- Tasks and keys travel over SSH stdin, not command-line arguments.
- Output is capped and timeouts are enforced.
- Prefer a dedicated, revocable DeepSeek API key.
- Use Tailscale ACLs to restrict peer access.
- Disable SSH password authentication after key login is verified.

## Limitations

- Windows peer only (the remote wrapper is PowerShell).
- The plugin does not install OpenSSH or bypass UAC.
- The local secret file is plaintext at rest, protected by the user profile
  ACL. Move to the DSH credential service later if required.
- Reverse use requires an SSH server on the other side.
