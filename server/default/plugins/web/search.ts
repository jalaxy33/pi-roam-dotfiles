import { isIP } from "node:net";
import { domainToASCII } from "node:url";
import { invalid, type Static } from "@earendil-works/pi-roam/v1";
import type { SearchEngine, SearchFilters } from "./contract.server.ts";
import type { SearchHit } from "./contract.ts";
import { publicPageUrl } from "./fetch-policy.ts";
import type { SearchInput } from "./own.ts";
import { clipText, titleOrUrl } from "./text.ts";

function filtersFor({ recencyFilter, domainFilter = [] }: Static<typeof SearchInput>): SearchFilters {
	const include = new Set<string>();
	const exclude = new Set<string>();
	for (const entry of domainFilter) {
		const value = entry.trim();
		const negative = value.startsWith("-");
		const raw = negative ? value.slice(1) : value;
		const host = /^[\p{L}\p{N}.-]+$/u.test(raw) ? domainToASCII(raw).replace(/\.$/, "") : "";
		if (!host.includes(".") || isIP(host) || host.length > 253 ||
			!host.split(".").every((label) => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label))) {
			throw invalid("args", "web: use domain names such as example.org or -docs.example.org");
		}
		(negative ? exclude : include).add(host);
	}
	return { include: [...include], exclude: [...exclude], recency: recencyFilter };
}

function allowed(hostname: string, filters: SearchFilters) {
	const host = hostname.replace(/\.$/, "");
	const matches = (domain: string) => host === domain || host.endsWith(`.${domain}`);
	return !filters.exclude.some(matches) && (!filters.include.length || filters.include.some(matches));
}

export async function searchWeb(engine: SearchEngine, input: Static<typeof SearchInput>, signal: AbortSignal) {
	const query = input.query.trim();
	if (!query) throw invalid("args", "web: enter a non-empty search query");
	const limit = input.limit ?? 5;
	const filters = filtersFor(input);
	const results: SearchHit[] = [];
	const seen = new Set<string>();
	for (const hit of await engine.search(query, limit, signal, filters)) {
		// Providers may treat domains as hints, especially with mixed include/exclude lists.
		const parsed = publicPageUrl(hit.url);
		if (!parsed || !allowed(parsed.hostname, filters)) continue;
		const url = parsed.href;
		if (seen.has(url)) continue;
		seen.add(url);
		results.push({ url, title: titleOrUrl(hit.title, url), snippet: clipText(hit.snippet, 1000) });
		if (results.length === limit) break;
	}
	return { engine: engine.id, results };
}
