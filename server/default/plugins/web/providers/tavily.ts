import type { SearchFilters, WebProvider } from "../contract.server.ts";
import { postJson } from "../http.ts";
import { searchHits } from "./search-api.ts";

const KEY = "TAVILY_API_KEY";

export const tavily = {
	id: "tavily",
	name: "Tavily",
	availability: () => (process.env[KEY]?.trim() ? "ready" : { missingKey: KEY }),

	async search(query, limit, signal, filters?: SearchFilters) {
		const data = await postJson("Tavily", KEY, "https://api.tavily.com/search", {
			query,
			max_results: limit,
			search_depth: "basic",
			include_answer: false,
			include_raw_content: false,
			time_range: filters?.recency,
			include_domains: filters?.include.length ? filters.include : undefined,
			exclude_domains: filters?.exclude.length ? filters.exclude : undefined,
		}, signal);
		return searchHits("Tavily", data.results, "content", "snippet");
	},
} satisfies WebProvider;
