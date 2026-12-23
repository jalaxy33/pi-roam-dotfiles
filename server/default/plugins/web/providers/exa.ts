import type { SearchFilters, WebProvider } from "../contract.server.ts";
import { requestJson, requiredKey } from "../http.ts";
import { searchHits, since } from "./search-api.ts";

const KEY = "EXA_API_KEY";

export const exa = {
	id: "exa",
	name: "Exa",
	availability: () => (process.env[KEY]?.trim() ? "ready" : { missingKey: KEY }),

	async search(query, limit, signal, filters?: SearchFilters) {
		const data = await requestJson("Exa", "https://api.exa.ai/search", signal, {
			headers: { "x-api-key": requiredKey("Exa", KEY) },
			body: {
				query,
				numResults: limit,
				type: "auto",
				contents: { text: { maxCharacters: 1000 } },
				startPublishedDate: filters?.recency && since(filters.recency),
				includeDomains: filters?.include.length ? filters.include : undefined,
				excludeDomains: filters?.exclude.length ? filters.exclude : undefined,
			},
		});
		return searchHits("Exa", data.results, "text", "summary");
	},
} satisfies WebProvider;
