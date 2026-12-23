import { invalid } from "@earendil-works/pi-roam/v1";
import type { SearchFilters, WebProvider } from "../contract.server.ts";
import { publicPageUrl } from "../fetch-policy.ts";
import { readJson } from "../http.ts";
import { openPublic } from "../public-http.ts";
import { queryWithDomains, queryWithFilters, searchHits } from "./search-api.ts";

const BASE = "SEARXNG_BASE_URL";

function endpoint() {
	const url = publicPageUrl(process.env[BASE]?.trim() ?? "");
	if (!url || url.search || url.hash) return;
	url.pathname = url.pathname.replace(/\/+$/, "") + "/search";
	return url;
}

export const searxng = {
	id: "searxng",
	name: "SearXNG",
	availability() {
		if (!process.env[BASE]?.trim()) return { missingKey: BASE };
		return endpoint() ? "ready" : "unavailable";
	},

	async search(query, _limit, signal, filters?: SearchFilters) {
		const url = endpoint();
		if (!url) throw invalid("args", `web: set ${BASE} to a public SearXNG instance without credentials or query parameters`);
		// SearXNG only documents day, month and year for time_range.
		const week = filters?.recency === "week";
		url.searchParams.set("q", week ? queryWithFilters(query, filters) : queryWithDomains(query, filters));
		url.searchParams.set("format", "json");
		if (filters?.recency && !week) url.searchParams.set("time_range", filters.recency);
		signal.throwIfAborted();
		const response = await openPublic(url, signal);
		try {
			if (response.statusCode !== 200) throw invalid("args", `web: SearXNG returned HTTP ${response.statusCode}`);
			const data = await readJson("SearXNG", response);
			return searchHits("SearXNG", data.results, "content");
		} finally {
			response.destroy();
		}
	},
} satisfies WebProvider;
