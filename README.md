# Vionheart Assistant

A GM-only Foundry VTT module and local Node.js service that let an AI assistant
execute JavaScript inside a running world — compendium edits, actor changes, item
creation — without server restarts or LevelDB lock issues.

## How it works

```
Agent ──POST /enqueue──► Node server (127.0.0.1:7331) ──► queue
Browser (GM) ◄──long-poll /next──┘
Browser executes JS in world context (game.*) ──POST /result──► agent reads it
```

- `scripts/bridge.js` — client module; polls the local server and runs commands.
- `tools/server.cjs` — the command queue/HTTP server.
- `tools/start-tray.bat` — starts the hidden server and Windows notification-area
  tray app.
- `setup.cjs` — optional Foundry setup-script entry point; only works with
  the standalone Node server distribution (the Electron app ignores it).

## API

The server listens on `127.0.0.1:7331` and accepts these endpoints:

- `POST /enqueue` queues JavaScript.
- `GET /next` delivers the next queued command.
- `POST /result` reports command success or failure.
- `GET /status` returns command history.
- `GET /result/:id` returns one command result.
- `POST /heartbeat` reports the active GM Foundry client.
- `GET /health` reports the server, client heartbeat, queue, and delivered counts.

The default port is `7331`. The Windows tray app generates a unique access token
on first launch and stores it in `%APPDATA%\Vionheart Assistant\config.json`.
Right-click the tray icon and choose **Copy access token for Foundry**, then
paste it into the Vionheart Assistant client setting in Foundry. Never commit
that local config file or share the token.

Use version `0.3.0` or later. Older builds used a shared built-in token and
should not be used.

Set `VIONHEART_ASSISTANT_PORT` or `VIONHEART_ASSISTANT_TOKEN` to override the
defaults. The legacy `DEVIN_BRIDGE_PORT` and `DEVIN_BRIDGE_TOKEN` variables are
still recognized. Command history is capped at 200 entries and expires after
one hour.

## Headless Windows tray

Run `tools\start-tray.bat` to start the Node server without leaving a console window open.
The server remains running in the Windows notification area and provides live
server status, a health-page shortcut, restart, and quit actions.

To start it automatically at sign-in, add this command to a batch file in your
Windows Startup folder (`shell:startup`):

```bat
start "" powershell.exe -NoProfile -ExecutionPolicy Bypass -STA -WindowStyle Hidden -File "C:\path\to\vionheart-assistant\tools\tray.ps1"
```

Both the tray host and Node server stop when Quit is selected.

## Install (manual)

1. Copy this folder into `<Foundry User Data>/Data/modules/vionheart-assistant`.
2. Enable **Vionheart Assistant** in the world's module settings (or Setup → Modules).
3. Install Node.js LTS, then run `tools/start-tray.bat` from the module folder.
   Add the command shown in **Headless Windows tray** to your Startup folder
   if it should launch at sign-in.
4. Right-click the tray icon and choose **Copy access token for Foundry**.
   In Foundry's Module Settings, paste it into **Vionheart Assistant access
   token**. This is a client-only setting; configure it on each GM computer
   running the tray software.
5. Refresh the world and join as GM. You should see
   *"Vionheart Assistant: listening for commands."*

## Install from GitHub

In Foundry Setup → Add-on Modules → Install Module, paste:

`https://raw.githubusercontent.com/XyrilP/vionheart-assistant/main/module.json`

The Foundry module download is released as `vionheart-assistant.zip`. Install
Node.js LTS and start the tray software separately on the same computer as the
GM's Foundry browser. Manifest installation will work once the first tagged
release publishes that ZIP.

## Publishing a release

Update `version` in `module.json`, commit the change, and push a matching tag
(`v<version>`, for example `v0.3.0`). The GitHub Actions release workflow
packages the module and publishes `vionheart-assistant.zip`.

## Install (with an AI agent — recommended)

If you use an AI agent with file/shell access, just tell it:

> Install Vionheart Assistant from its GitHub manifest, enable it in my world,
> start the local tray software and open its health page. I will copy the tray
> access token into the local Foundry client setting, then verify the bridge.

The token remains on the GM computer and must be entered by the user.

## Security notes

- The server binds to `127.0.0.1` only and requires a unique per-install token.
  The token lives in the user's application data folder, not in the module.
  `x-devin-token` header name is retained for compatibility.
- Commands execute as GM with full world access — treat the token like a
  password; anyone who can reach port 7331 AND knows the token can run code
  in your world. Keep the token private if you redistribute the module.
- Only ONE GM browser session should be connected; the first client to poll
  wins each command.

## Files

| File | Purpose |
|---|---|
| `module.json` | Module manifest |
| `scripts/bridge.js` | Client-side poller/executor (esmodule) |
| `setup.cjs` | Setup-script entry (requires the server) |
| `tools/server.cjs` | Command queue server (direct use requires a configured token) |
| `tools/tray.ps1` | Hidden Windows notification-area tray host |
| `tools/vionheart-book.ico` | Tray icon based on the Vionheart book image |
| `tools/start-tray.bat` | Starts the tray host |
| `.github/workflows/release.yml` | Packages and publishes tagged releases |
