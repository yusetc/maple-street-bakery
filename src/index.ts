import { BUSINESS, instructions } from "./knowledge.ts";

type ChatMessage = { role: "user" | "assistant"; content: string };

const MAX_MESSAGES = 20;
const MAX_LENGTH = 600;
const MAX_BODY = 16_000;

/** Basic rate limit per IP address. It lives in memory: fine for a demo, not for production. */
const WINDOW_MS = 10 * 60 * 1000;
const MAX_PER_WINDOW = 40;
const hits = new Map<string, { since: number; count: number }>();

export default {
	async fetch(req, env): Promise<Response> {
		const url = new URL(req.url);
		if (!url.pathname.startsWith("/api/")) {
			return env.ASSETS.fetch(req);
		}

		if (url.pathname !== "/api/chat") {
			return json({ error: "not_found" }, 404);
		}
		if (req.method !== "POST") {
			return json({ error: "method_not_allowed" }, 405);
		}
		// Only accept requests made from this site's own page.
		if (req.headers.get("origin") !== url.origin) {
			return json({ error: "origin_not_allowed" }, 403);
		}
		if (!withinLimit(req.headers.get("cf-connecting-ip") ?? "local")) {
			return json({ error: "too_many_requests" }, 429);
		}

		const messages = await readMessages(req);
		if (!messages) {
			return json({ error: "invalid_messages" }, 400);
		}
		return chat(messages, env);
	},
} satisfies ExportedHandler<Env>;

async function chat(messages: Array<ChatMessage>, env: Env): Promise<Response> {
	const answer = await ask(messages, env);

	// Fallback: if the model fails or the daily quota runs out, the visitor
	// still gets a way to reach the shop instead of an error.
	const fallback = !answer;
	const reply = answer || `I can't answer right now. Please call us at ${BUSINESS.phone}.`;

	// Nothing is stored: the conversation lives only in the visitor's browser.
	return json({ reply, fallback });
}

async function ask(messages: Array<ChatMessage>, env: Env): Promise<string> {
	if (!env.AI) {
		// `cf dev` runs without the AI binding (see cloudflare.config.ts).
		const last = messages.at(-1)?.content ?? "";
		return `Mock reply for local testing. You said: "${last.slice(0, 80)}".`;
	}
	try {
		const out: unknown = await env.AI.run(env.MODEL, {
			messages: [{ role: "system", content: instructions() }, ...messages],
			max_tokens: 400,
			temperature: 0.2,
		});
		return textOf(out);
	} catch {
		return "";
	}
}

async function readMessages(req: Request): Promise<Array<ChatMessage> | null> {
	const raw = await req.text().catch(() => "");
	if (!raw || raw.length > MAX_BODY) {
		return null;
	}
	let body: unknown;
	try {
		body = JSON.parse(raw);
	} catch {
		return null;
	}
	const list = child(body, "messages");
	if (!Array.isArray(list) || list.length === 0 || list.length > MAX_MESSAGES) {
		return null;
	}
	const messages: Array<ChatMessage> = [];
	for (const item of list as Array<unknown>) {
		const role = text(item, "role");
		const content = text(item, "content")?.trim();
		// "system" and any other invented role are rejected.
		if ((role !== "user" && role !== "assistant") || !content || content.length > MAX_LENGTH) {
			return null;
		}
		messages.push({ role, content });
	}
	return messages.at(-1)?.role === "user" ? messages : null;
}

/** Workers AI models don't all return the same shape. */
function textOf(out: unknown): string {
	if (typeof out === "string") {
		return out.trim();
	}
	const choices = child(out, "choices");
	const first = Array.isArray(choices) ? child(choices, "0") : undefined;
	const reply =
		text(out, "response") ??
		text(out, "output_text") ??
		text(child(first, "message"), "content") ??
		text(child(out, "result"), "response");
	return reply?.trim() ?? "";
}

/** Reads `value[key]` when it is a string. */
function text(value: unknown, key: string): string | undefined {
	const found = property(value, key);
	return typeof found === "string" ? found : undefined;
}

/** Reads `value[key]` when it is an object or an array. */
function child(value: unknown, key: string): object | undefined {
	const found = property(value, key);
	return typeof found === "object" && found !== null ? found : undefined;
}

function property(value: unknown, key: string): string | object | null | undefined {
	if (typeof value !== "object" || value === null) {
		return undefined;
	}
	const found: unknown = Object.getOwnPropertyDescriptor(value, key)?.value;
	return typeof found === "string" || typeof found === "object" ? found : undefined;
}

function withinLimit(ip: string): boolean {
	const now = Date.now();
	const hit = hits.get(ip);
	if (!hit || now - hit.since > WINDOW_MS) {
		if (hits.size > 5000) {
			hits.clear();
		}
		hits.set(ip, { since: now, count: 1 });
		return true;
	}
	hit.count += 1;
	return hit.count <= MAX_PER_WINDOW;
}

function json(body: unknown, status = 200): Response {
	return new Response(JSON.stringify(body), {
		status,
		headers: {
			"content-type": "application/json; charset=utf-8",
			"cache-control": "no-store",
			"x-content-type-options": "nosniff",
			"referrer-policy": "no-referrer",
			"x-robots-tag": "noindex, nofollow",
		},
	});
}
