import { invalid } from "@earendil-works/pi-roam/v1";
import type { SearchFilters } from "../contract.server.ts";
import type { SearchHit } from "../contract.ts";
import { record } from "../http.ts";

export function searchHits(name: string, rows: unknown, ...fields: string[]): SearchHit[] {
	if (!Array.isArray(rows)) throw invalid("args", `web: invalid ${name} search response`);
	const hits: SearchHit[] = [];
	for (const row of rows) {
		if (!record(row) || typeof row.url !== "string") continue;
		let snippet = "";
		for (const field of fields) {
			const value = row[field];
			if (typeof value === "string" && value.trim()) {
				snippet = value;
				break;
			}
		}
		hits.push({ url: row.url, title: typeof row.title === "string" ? row.title : "", snippet });
	}
	return hits;
}

export function since(recency: NonNullable<SearchFilters["recency"]>) {
	const days = { day: 1, week: 7, month: 30, year: 365 }[recency];
	return new Date(Date.now() - days * 86_400_000).toISOString();
}

export function queryWithDomains(query: string, filters?: SearchFilters) {
	const terms = [query];
	if (filters?.include.length) {
		terms.push(`(${filters.include.map((domain) => `site:${domain}`).join(" OR ")})`);
	}
	for (const domain of filters?.exclude ?? []) terms.push(`-site:${domain}`);
	return terms.join(" ");
}

export function queryWithFilters(query: string, filters?: SearchFilters) {
	const terms = queryWithDomains(query, filters);
	return filters?.recency ? `${terms} after:${since(filters.recency).slice(0, 10)}` : terms;
}
