// Vionheart Assistant — polls localhost for commands to execute in the world
// in world context (GM only). Pair with tools/server.cjs.

const BRIDGE_URL = "http://127.0.0.1:7331";
const MODULE_ID = "vionheart-assistant";
const TOKEN_SETTING = "accessToken";
const CLIENT_ID = foundry.utils.randomID();
let stopped = false;
let bridgeToken = "";

Hooks.once("init", () => {
	game.settings.register(MODULE_ID, TOKEN_SETTING, {
		name: "Vionheart Assistant access token",
		hint: "Paste the token copied from the Vionheart Assistant tray icon. It is stored locally for this Foundry client.",
		scope: "client",
		config: true,
		type: String,
		default: ""
	});
});

Hooks.once("ready", () => {
	if (!game.user?.isGM) {
		console.warn("Vionheart Assistant: not GM, disabled.");
		return;
	}
	bridgeToken = game.settings.get(MODULE_ID, TOKEN_SETTING)?.trim() ?? "";
	if (!bridgeToken) {
		console.error("Vionheart Assistant: access token is not configured.");
		ui.notifications?.warn("Vionheart Assistant: copy the access token from the tray icon and set it in Module Settings.");
		return;
	}
	console.log("Vionheart Assistant: polling", BRIDGE_URL);
	ui.notifications?.info("Vionheart Assistant: listening for commands.");
	void heartbeat();
	void poll();
});

async function heartbeat() {
	while (!stopped) {
		try {
			await fetch(`${BRIDGE_URL}/heartbeat`, {
				method: "POST",
				cache: "no-store",
				headers: {
					"Content-Type": "application/json",
					"x-devin-token": bridgeToken
				},
				body: JSON.stringify({
					id: CLIENT_ID,
					worldId: game.world?.id,
					worldTitle: game.world?.title,
					userName: game.user?.name,
					isGM: game.user?.isGM
				})
			});
		} catch (err) {
			console.warn("Vionheart Assistant: heartbeat error -", err);
		}
		await new Promise(resolve => setTimeout(resolve, 10_000));
	}
}

async function poll() {
	while (!stopped) {
		try {
			const controller = new AbortController();
			const timeout = setTimeout(() => controller.abort(), 30_000);
			const res = await fetch(`${BRIDGE_URL}/next`, {
				cache: "no-store",
				signal: controller.signal,
				headers: { "x-devin-token": bridgeToken }
			});
			clearTimeout(timeout);
			if (res.status === 200) {
				const cmd = await res.json();
				if (cmd && cmd.code) {
					const result = await runCommand(cmd.code);
					await fetch(`${BRIDGE_URL}/result`, {
						method: "POST",
						cache: "no-store",
						headers: {
							"Content-Type": "application/json",
							"x-devin-token": bridgeToken
						},
						body: JSON.stringify({ id: cmd.id, ...result })
					}).catch(err => console.warn("Vionheart Assistant: result error -", err));
				}
			} else if (res.status === 401) {
				console.error("Vionheart Assistant: server rejected the access token; check the Foundry module setting.");
				await new Promise(resolve => setTimeout(resolve, 10_000));
			}
		} catch (err) {
			if (err?.name !== "AbortError") console.warn("Vionheart Assistant: poll error -", err);
			await new Promise(resolve => setTimeout(resolve, 2_000));
		}
	}
}

async function runCommand(code) {
	try {
		const fn = new Function(`"use strict";\nreturn (async () => {\n${code}\n})();`);
		const out = await fn();
		return {
			ok: true,
			output: out === undefined ? "(no return value)" : stringify(out)
		};
	} catch (err) {
		return { ok: false, error: String(err?.stack ?? err) };
	}
}

function stringify(value) {
	if (typeof value === "string") return value;
	try {
		return JSON.stringify(value, getCircularReplacer(), 2);
	} catch {
		return String(value);
	}
}

function getCircularReplacer() {
	const seen = new WeakSet();
	return (key, value) => {
		if (typeof value === "object" && value !== null) {
			if (seen.has(value)) return "[Circular]";
			seen.add(value);
		}
		if (value instanceof foundry.abstract.Document) {
			return { _id: value.id, name: value.name, type: value.type };
		}
		return value;
	};
}
