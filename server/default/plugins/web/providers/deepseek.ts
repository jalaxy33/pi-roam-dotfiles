import { invalid } from "@earendil-works/pi-roam/v1";
import type { SearchFilters, WebProvider } from "../contract.server.ts";
import { postJson } from "../http.ts";
import { queryWithFilters, searchHits } from "./search-api.ts";

const KEY = "DEEPSEEK_API_KEY";

export const deepseek = {
	id: "deepseek",
	name: "DeepSeek",
	availability: () => (process.env[KEY]?.trim() ? "ready" : { missingKey: KEY }),

	async search(query, limit, signal, filters?: SearchFilters) {
		const data = await request("search", { query: queryWithFilters(query, filters), count: limit, need_content: false }, signal);
		return searchHits("DeepSeek", data.results, "snippet", "summary");
	},

	async fetch(url, signal) {
		const data = await request("fetch", { url: url.href }, signal);
		if (typeof data.title !== "string" || typeof data.content !== "string") {
			throw invalid("args", "web: invalid DeepSeek fetch response");
		}
		// DeepSeek returns only a title and Markdown, not the destination of any redirects.
		return { kind: "markdown", url: url.href, title: data.title, content: data.content };
	},
} satisfies WebProvider;

function request(operation: "search" | "fetch", body: object, signal: AbortSignal) {
	return postJson("DeepSeek", KEY, `https://api.deepseek.com/v1/tools/${operation}`, body, signal);
}
