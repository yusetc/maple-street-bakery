import { bindings, defineConfig } from "cf/config";
import * as entrypoint from "./src/index.ts" with { type: "cf-worker" };

export default defineConfig(({ mode }) => ({
	worker: {
		name: "maple-street-bakery",
		compatibilityDate: "2026-12-17",
		entrypoint,
		env: {
			// The website: everything in public/ is served as static files.
			ASSETS: bindings.assets(),
			// Any chat model from https://developers.cloudflare.com/workers-ai/models/
			MODEL: bindings.text("@cf/meta/llama-3.1-8b-instruct-fp8-fast"),
			// Workers AI: no API keys. The free plan includes 10,000 neurons a day.
			// Only production gets it: in `cf dev` the assistant answers with a canned reply,
			// so you can try the site without a Cloudflare account.
			...(mode === "production" ? { AI: bindings.ai() } : null),
		},
	},
}));
