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
- `tools/start-bridge.bat` — launches the server; place it in your Startup
  folder (`shell:startup`) so it runs at every logon.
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

Set `DEVIN_BRIDGE_PORT` or `DEVIN_BRIDGE_TOKEN` environment variables to override
the defaults. These legacy variable names are retained for compatibility. Command
history is capped at 200 entries and expires after one hour.

## Headless Windows tray

Run `tools\start-tray.bat` to start the Node server without leaving a console window open.
The server remains running in the Windows notification area and provides live
server status, a health-page shortcut, restart, and quit actions.

To start it automatically at sign-in, add this command to a batch file in your
Windows Startup folder (`shell:startup`):

```bat
start "" powershell.exe -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "C:\path\to\vionheart-assistant\tools\tray.ps1"
```

Both the tray host and Node server stop when Quit is selected.

## Install (manual)

1. Copy this folder into `<Foundry User Data>/Data/modules/vionheart-assistant`.
2. Enable **Vionheart Assistant** in the world's module settings (or Setup → Modules).
3. Start the headless tray server by running `tools/start-tray.bat`. To
   auto-start at sign-in, add the command shown in **Headless Windows tray**
   to a batch file in your Startup folder (`Win+R` → `shell:startup`).
   (Node.js must be installed.)
4. Join the world as GM. You should see
   *"Vionheart Assistant: listening for commands."*

## Install (with an AI agent — recommended)

If you use an AI agent with file/shell access, just tell it:

> Install the Vionheart Assistant module at `<path to this folder>`: enable it for my
> world, configure the tray launcher to start at sign-in and launch it,
> then verify the bridge responds on `http://127.0.0.1:7331/status` with the
> token header.

The agent can do every step — module registration, options.json edit, and a
live round-trip test — without you touching config files.

## Security notes

- The server binds to `127.0.0.1` only and requires a shared token. The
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
| `tools/server.cjs` | Command queue server (`node server.cjs` also works standalone) |
| `tools/tray.ps1` | Hidden Windows notification-area tray host |
| `tools/vionheart-book.ico` | Tray icon based on the Vionheart book image |
| `tools/start-tray.bat` | Starts the tray host |
