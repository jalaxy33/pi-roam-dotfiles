import { invalid } from "@earendil-works/pi-roam/v1";
import type { SearchFilters, WebProvider } from "../contract.server.ts";
import { record, requestJson } from "../http.ts";
import { queryWithFilters, searchHits } from "./search-api.ts";

export const anysearch = {
	id: "anysearch",
	name: "AnySearch",

	async search(query, limit, signal, filters?: SearchFilters) {
		const key = process.env.ANYSEARCH_API_KEY?.trim();
		const response = await requestJson("AnySearch", "https://api.anysearch.com/v1/search", signal, {
			headers: key ? { Authorization: `Bearer ${key}` } : undefined,
			body: { query: queryWithFilters(query, filters), max_results: Math.min(10, limit) },
		});
		if (response.code !== 0 || !record(response.data)) throw invalid("args", "web: AnySearch search failed");
		return searchHits("AnySearch", response.data.results, "snippet", "content");
	},
} satisfies WebProvider;
