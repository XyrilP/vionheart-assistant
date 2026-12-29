// Vionheart Assistant command server.
// Run: node server.cjs   (from this directory)
// Endpoints:
//   POST /enqueue  { "code": "..." }        -> { id }
//   GET  /next                              -> { id, code }  (marks delivered)
//   POST /result    { id, ok, output|error } (called by Foundry)
//   GET  /status                           -> all commands + results
//   GET  /result/:id                       -> single result
//   GET  /health                           -> server and Foundry client heartbeat
//   POST /heartbeat                        -> report the connected GM client

const http = require("http");
const crypto = require("crypto");
const fs = require("fs");
const os = require("os");
const path = require("path");
const PORT = Number(process.env.VIONHEART_ASSISTANT_PORT ?? process.env.DEVIN_BRIDGE_PORT ?? 7331);
const MAX_COMMANDS = 200;
const MAX_BODY_BYTES = 5_000_000;
const COMMAND_HISTORY_MS = 60 * 60 * 1000;
const HEARTBEAT_TIMEOUT_MS = 30_000;

function loadToken() {
	const environmentToken = process.env.VIONHEART_ASSISTANT_TOKEN ?? process.env.DEVIN_BRIDGE_TOKEN;
	const configRoot = process.env.APPDATA || (process.platform === "win32"
		? path.join(os.homedir(), "AppData", "Roaming")
		: path.join(os.homedir(), ".config"));
	const configPath = path.join(configRoot, "Vionheart Assistant", "config.json");
	let token = environmentToken;

	if (!token) {
		let config;
		try {
			config = JSON.parse(fs.readFileSync(configPath, "utf8"));
		} catch (error) {
			if (error.code === "ENOENT") {
				throw new Error(`No access token is configured. Start the Vionheart Assistant tray app to create ${configPath}.`);
			}
			throw error;
		}
		token = config.token;
	}

	if (typeof token !== "string" || token.trim().length < 32) {
		throw new Error("The Vionheart Assistant access token must contain at least 32 characters.");
	}
	return token.trim();
}

const TOKEN = loadToken();

/** @type {Map<string, {id:string, code:string, status:string, enqueuedAt:number, deliveredAt?:number, result?:any}>} */
const commands = new Map();
/** @type {Array<(cmd:any|null)=>void>} */
const waiters = [];
const clients = new Map();

function json(res, status, body) {
	res.writeHead(status, {
		"Content-Type": "application/json",
		"Access-Control-Allow-Origin": "*",
		"Access-Control-Allow-Methods": "GET,POST,OPTIONS",
		"Access-Control-Allow-Headers": "Content-Type, x-devin-token"
	});
	res.end(JSON.stringify(body));
}

function readBody(req) {
	return new Promise((resolve, reject) => {
		let data = "";
		req.on("data", c => {
			data += c;
			if (data.length > MAX_BODY_BYTES) {
				const err = new Error("request body too large");
				err.status = 413;
				reject(err);
				req.destroy();
			}
		});
		req.on("end", () => { try { resolve(data ? JSON.parse(data) : {}); } catch (e) { reject(e); } });
		req.on("error", reject);
	});
}

function pruneCommands() {
	const cutoff = Date.now() - COMMAND_HISTORY_MS;
	for (const [id, cmd] of commands) {
		if ((cmd.result || cmd.status === "error") && (cmd.completedAt ?? 0) < cutoff) {
			commands.delete(id);
		}
	}
	while (commands.size > MAX_COMMANDS) {
		const oldest = commands.keys().next().value;
		if (!oldest) break;
		commands.delete(oldest);
	}
}

setInterval(pruneCommands, 60_000).unref();

const server = http.createServer(async (req, res) => {
	const url = new URL(req.url, `http://127.0.0.1:${PORT}`);

	if (req.method === "OPTIONS") return json(res, 204, {});
	if (req.headers["x-devin-token"] !== TOKEN) return json(res, 401, { error: "bad token" });

	try {
		if (req.method === "GET" && url.pathname === "/health") {
			pruneCommands();
			const now = Date.now();
			const activeClients = [...clients.entries()]
				.filter(([, client]) => now - client.lastSeen < HEARTBEAT_TIMEOUT_MS)
				.map(([id, client]) => ({ id, lastSeen: client.lastSeen, ...client.info }));
			return json(res, 200, {
				ok: true,
				port: PORT,
				foundryConnected: activeClients.length > 0,
				clients: activeClients,
				queued: [...commands.values()].filter(c => c.status === "queued").length,
				delivered: [...commands.values()].filter(c => c.status === "delivered").length
			});
		}

		if (req.method === "POST" && url.pathname === "/heartbeat") {
			const body = await readBody(req);
			const id = String(body.id ?? "unknown");
			clients.set(id, {
				lastSeen: Date.now(),
				info: {
					worldId: body.worldId ?? null,
					worldTitle: body.worldTitle ?? null,
					userName: body.userName ?? null,
					isGM: body.isGM === true
				}
			});
			return json(res, 200, { ok: true });
		}

		if (req.method === "POST" && url.pathname === "/enqueue") {
			const body = await readBody(req);
			if (!body.code) return json(res, 400, { error: "missing code" });
			if (typeof body.code !== "string") return json(res, 400, { error: "code must be a string" });
			const id = crypto.randomUUID();
			const cmd = { id, code: body.code, status: "queued", enqueuedAt: Date.now() };
			commands.set(id, cmd);
			pruneCommands();
			while (waiters.length) waiters.shift()(cmd);
			return json(res, 200, { id });
		}

		if (req.method === "GET" && url.pathname === "/next") {
			const deliver = cmd => {
				if (!cmd) return json(res, 204, {});
				cmd.status = "delivered";
				cmd.deliveredAt = Date.now();
				return json(res, 200, { id: cmd.id, code: cmd.code });
			};
			for (const cmd of commands.values()) {
				if (cmd.status === "queued") return deliver(cmd);
			}
			// long-poll: hold the request until a command is enqueued or ~25s passes
			const waiter = cmd => { clearTimeout(timer); deliver(cmd); };
			const timer = setTimeout(() => {
				const i = waiters.indexOf(waiter);
				if (i !== -1) waiters.splice(i, 1);
				deliver(null);
			}, 25000);
			waiters.push(waiter);
			req.on("close", () => {
				const i = waiters.indexOf(waiter);
				if (i !== -1) waiters.splice(i, 1);
				clearTimeout(timer);
			});
			return;
		}

		if (req.method === "POST" && url.pathname === "/result") {
			const body = await readBody(req);
			const cmd = commands.get(body.id);
			if (!cmd) return json(res, 404, { error: "unknown id" });
			cmd.status = body.ok ? "done" : "error";
			cmd.result = body;
			cmd.completedAt = Date.now();
			return json(res, 200, { ok: true });
		}

		if (req.method === "GET" && url.pathname === "/status") {
			const list = [...commands.values()].map(c => ({
				id: c.id, status: c.status, enqueuedAt: c.enqueuedAt,
				deliveredAt: c.deliveredAt, code: c.code.slice(0, 200),
				result: c.result
			}));
			return json(res, 200, list);
		}

		if (req.method === "GET" && url.pathname.startsWith("/result/")) {
			const id = url.pathname.slice(8);
			const cmd = commands.get(id);
			if (!cmd || !cmd.result) return json(res, 404, { error: "no result" });
			return json(res, 200, cmd.result);
		}

		json(res, 404, { error: "not found" });
	} catch (e) {
		json(res, e.status ?? 500, { error: String(e.message ?? e) });
	}
});

server.on("error", err => {
	if (err.code === "EADDRINUSE") {
		console.log(`Vionheart Assistant: port ${PORT} already in use — another instance is running.`);
	} else {
		console.error("Vionheart Assistant server error:", err);
	}
});

server.listen(PORT, "127.0.0.1", () => {
	console.log(`Vionheart Assistant server on http://127.0.0.1:${PORT}`);
	console.log("Endpoints: POST /enqueue, GET /next, POST /result, GET /status, GET /result/:id");
});
