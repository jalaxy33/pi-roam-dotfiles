import type { SearchFilters, WebProvider } from "../contract.server.ts";
import { record, requestJson, requiredKey } from "../http.ts";
import { queryWithDomains, searchHits } from "./search-api.ts";

const KEY = "BRAVE_API_KEY";
const freshness = { day: "pd", week: "pw", month: "pm", year: "py" };

export const brave = {
	id: "brave",
	name: "Brave Search",
	availability: () => (process.env[KEY]?.trim() ? "ready" : { missingKey: KEY }),

	async search(query, limit, signal, filters?: SearchFilters) {
		const params = new URLSearchParams({
			q: queryWithDomains(query, filters),
			count: String(limit),
			safesearch: "moderate",
			text_decorations: "false",
		});
		if (filters?.recency) params.set("freshness", freshness[filters.recency]);
		const { web } = await requestJson("Brave", `https://api.search.brave.com/res/v1/web/search?${params}`, signal, {
			headers: { "X-Subscription-Token": requiredKey("Brave", KEY) },
		});
		return searchHits("Brave", record(web) ? web.results : undefined, "description");
	},
} satisfies WebProvider;
