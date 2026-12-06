# dsh-bridge

Symmetric DSH bridge over SSH/Tailscale. It exposes two agent tools:

- `bridge_status` — check SSH, remote wrapper, repo, DSH CLI, and API-key state.
- `bridge_run` — send one task to the peer DSH headless and return stdout/stderr/exit code.

The same plugin can be installed on both machines:

- AS78 (home): `peer: g16`
- G16 (company): `peer: as78`

## Requirements

- DSH desktop app on both sides.
- SSH key login from the local machine to the peer.
- Peer-side OpenSSH Server.
- Peer-side DSH headless wrapper (included in `remote/`).
- Peer-side `DEEPSEEK_API_KEY` for headless execution.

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

Then install and restart DSH:

```powershell
cd "$env:USERPROFILE\.dsh\profiles\desktop"
npx --yes pnpm install
```

If the peer clones this repo from GitHub, use the clone path instead:

```json
"dsh-bridge": "link:C:/Users/lzyof/dsh-bridge"
```

## Configure

Edit `cordis.patch.yml` in this package, or override the same plugin config in the profile:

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
```

For the G16 side, use the AS78 SSH alias and the AS78 wrapper path.

## Install the peer wrapper

On the peer, from the cloned repo:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\remote\install-remote.ps1
```

This copies `run-headless.ps1` to `C:\dsh-bridge\run-headless.ps1`.

The wrapper supports:

```powershell
# status JSON
C:\dsh-bridge\run-headless.ps1 -Status

# read task from stdin
"回复 OK" | C:\dsh-bridge\run-headless.ps1

# JSON mode + session
"检查当前仓库" | C:\dsh-bridge\run-headless.ps1 -Json -SessionId my-session
```

## Agent examples

```text
bridge_status()
```

```text
bridge_run(task="检查当前仓库，跑测试，只报告失败项", json=true)
```

## Security

- No API keys or private keys are stored in this repository.
- The plugin never accepts an arbitrary host; it uses `sshHost` from config.
- It only invokes the configured wrapper, not arbitrary remote commands.
- Tasks are sent on stdin, not interpolated into a shell string.
- Output is capped and timeouts are enforced.
- Use Tailscale ACLs to restrict peer access.
- Disable SSH password authentication after key login is verified.

## Limitations

- Windows peer only (the remote wrapper is PowerShell).
- The plugin does not install OpenSSH, set API keys, or bypass UAC.
- `bridge_run` fails with `MISSING_CREDENTIAL` until the peer has `DEEPSEEK_API_KEY`.
- Reverse use requires an SSH server on the other side.
