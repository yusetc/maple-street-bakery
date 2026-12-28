"use strict";

// The conversation lives only in this variable: reload the page and it's gone.
const history = [];
let busy = false;

const $ = (id) => document.getElementById(id);
const el = {
	panel: $("assistant"),
	launcher: $("launcher"),
	close: $("close"),
	messages: $("messages"),
	suggestions: $("suggestions"),
	form: $("chat-form"),
	text: $("text"),
	error: $("chat-error"),
};

const GREETING =
	"Hi! I'm the bakery's virtual assistant. Ask me about opening hours, the menu or how to order.";

function bubble(role, text, extra) {
	const div = document.createElement("div");
	div.className = "bubble " + role + (extra ? " " + extra : "");
	div.textContent = text;
	el.messages.append(div);
	el.messages.scrollTop = el.messages.scrollHeight;
	return div;
}

function showError(text) {
	el.error.textContent = text;
	el.error.hidden = false;
}

function openPanel() {
	el.panel.hidden = false;
	el.launcher.hidden = true;
	el.launcher.setAttribute("aria-expanded", "true");
	if (!el.messages.children.length) {
		bubble("assistant", GREETING);
	}
	el.text.focus();
}

function closePanel() {
	el.panel.hidden = true;
	el.launcher.hidden = false;
	el.launcher.setAttribute("aria-expanded", "false");
	el.launcher.focus();
}

for (const button of document.querySelectorAll(".open-assistant")) {
	button.addEventListener("click", openPanel);
}
el.close.addEventListener("click", closePanel);
document.addEventListener("keydown", (e) => {
	if (e.key === "Escape" && !el.panel.hidden) {
		closePanel();
	}
});

async function send(text) {
	const clean = text.trim();
	if (!clean || busy) {
		return;
	}
	busy = true;
	el.error.hidden = true;
	el.suggestions.hidden = true;
	bubble("user", clean);
	history.push({ role: "user", content: clean });
	const waiting = bubble("assistant", "Typing…", "thinking");

	try {
		// Only the last turns travel: less data, lower cost, faster answers.
		const r = await fetch("/api/chat", {
			method: "POST",
			headers: { "content-type": "application/json" },
			body: JSON.stringify({ messages: history.slice(-12) }),
		});
		const body = await r.json().catch(() => ({}));
		waiting.remove();
		if (r.status === 429) {
			history.pop();
			showError("Too many questions right now. Please try again in a few minutes.");
		} else if (r.status !== 200 || !body.reply) {
			history.pop();
			showError("Something went wrong. Please try again or call (555) 010-0142.");
		} else {
			bubble("assistant", body.reply);
			history.push({ role: "assistant", content: body.reply });
		}
	} catch {
		waiting.remove();
		history.pop();
		showError("No connection. Check your internet and try again.");
	} finally {
		busy = false;
	}
}

el.form.addEventListener("submit", (e) => {
	e.preventDefault();
	const text = el.text.value;
	el.text.value = "";
	void send(text);
});

for (const suggestion of el.suggestions.querySelectorAll("button")) {
	suggestion.addEventListener("click", () => {
		void send(suggestion.textContent || "");
	});
}
