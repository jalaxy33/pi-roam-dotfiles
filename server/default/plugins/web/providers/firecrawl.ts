import { invalid } from "@earendil-works/pi-roam/v1";
import type { PageReader, SearchFilters, WebProvider } from "../contract.server.ts";
import { postJson, record } from "../http.ts";
import { searchHits } from "./search-api.ts";

const KEY = "FIRECRAWL_API_KEY";

async function request(endpoint: "search" | "scrape", body: object, signal: AbortSignal) {
	const result = await postJson("Firecrawl", KEY, `https://api.firecrawl.dev/v2/${endpoint}`, body, signal);
	if (result.success !== true || !record(result.data)) {
		throw invalid("args", `web: invalid Firecrawl ${endpoint} response`);
	}
	return result.data;
}

export const firecrawl = {
	id: "firecrawl",
	name: "Firecrawl",
	availability: () => (process.env[KEY]?.trim() ? "ready" : { missingKey: KEY }),
	fetch: readPage,
	async search(query, limit, signal, filters?: SearchFilters) {
		const tbs = { day: "qdr:d", week: "qdr:w", month: "qdr:m", year: "qdr:y" };
		// Firecrawl accepts only one domain list. The common result filter enforces both.
		const data = await request("search", {
			query, limit, sources: ["web"],
			...(filters?.recency && { tbs: tbs[filters.recency] }),
			...(filters?.include.length ? { includeDomains: filters.include }
				: filters?.exclude.length ? { excludeDomains: filters.exclude } : {}),
		}, signal);
		return searchHits("Firecrawl", data.web, "description");
	},
} satisfies WebProvider;

async function readPage(url: URL, signal: AbortSignal): ReturnType<PageReader> {
	const data = await request("scrape", {
		url: url.href,
		formats: ["markdown"],
		onlyMainContent: true,
		parsers: [],
		storeInCache: false,
		timeout: 15_000,
	}, signal);
	const meta = data.metadata;
	if (!record(meta) || typeof meta.url !== "string" || typeof data.markdown !== "string") {
		throw invalid("args", "web: invalid Firecrawl page response");
	}
	if (typeof meta.statusCode === "number" && (meta.statusCode < 200 || meta.statusCode >= 300)) {
		throw invalid("args", `web: page returned HTTP ${meta.statusCode}`);
	}
	const title = Array.isArray(meta.title) ? meta.title[0] : meta.title;
	return { kind: "markdown", url: meta.url, title: typeof title === "string" ? title : "", content: data.markdown };
}
