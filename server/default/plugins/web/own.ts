import {
	arr,
	bool,
	described,
	int,
	MessageSchema,
	method,
	obj,
	oneOf,
	opt,
	Server,
	type Static,
	str,
	ThingId,
	union,
} from "@earendil-works/pi-roam/v1";
import { ProviderAvailability, SearchHit, WEB_TOOLS } from "./contract.ts";
import { webPlugin } from "./plugin.ts";

const Query = described(str({ min: 1, max: 1000 }), "Public search terms. Never include secrets.");
const Queries = arr(Query, { min: 1, max: 8 });
const searchOptions = {
	limit: opt(described(int({ min: 1, max: 20 }), "Results per query, default 5.")),
	recencyFilter: opt(oneOf("day", "week", "month", "year")),
	domainFilter: opt(described(
		arr(str({ min: 1, max: 254 }), { max: 20 }),
		"Include example.org or exclude -docs.example.org. Matches subdomains too.",
	)),
};
export const SearchInput = obj({ query: Query, ...searchOptions });
const SearchBatch = obj({ queries: Queries, ...searchOptions });
export const SearchArgs = obj({ query: opt(Query), queries: opt(Queries), ...searchOptions });
export const SearchAnswer = obj({ engine: str(), results: arr(SearchHit) });
const Searches = obj({
	queries: arr(union([obj({ query: str(), engine: str(), results: arr(SearchHit) }), obj({ query: str(), error: str() })])),
});
export const SearchOutput = union([SearchAnswer, Searches]);

const Url = described(str({ min: 1, max: 4096 }), "Public HTTP(S) URL only. Never include secrets or private links.");
const Urls = arr(Url, { min: 1, max: 10 });
const mode = opt(described(oneOf("readable", "raw", "repo"), "Default readable. Raw text and Git require Local."));
export const FetchInput = obj({ url: Url, mode });
const FetchBatch = obj({ urls: Urls, mode });
export const FetchArgs = obj({ url: opt(Url), urls: opt(Urls), mode });
export const Page = obj({
	url: described(str(), "Source URL. The requested URL if the reader does not report the final URL."),
	title: str(),
	content: described(str(), "Markdown, extracted PDF text, repository contents or raw text."),
	truncated: described(bool(), "Web tools shortened the result due to a page, entry or character limit."),
});
const Pages = obj({ urls: arr(union([Page, obj({ url: str(), error: str() })])) });
export const FetchOutput = union([Page, Pages]);

const Tool = oneOf(...WEB_TOOLS);
const ProviderId = str({ max: 128, pattern: "^[a-z][a-z0-9._-]*$" });
export const ProviderInfo = obj({
	id: ProviderId,
	name: union([str({ min: 1, max: 128 }), MessageSchema]),
	tools: arr(Tool, { min: 1 }),
	availability: ProviderAvailability,
});
export type ProviderInfo = Static<typeof ProviderInfo>;
export const ProviderChoices = obj({ search: str(), fetch: str() });
export const SelectProvider = obj({ tool: Tool, id: ProviderId });

export const ProviderSettings = webPlugin.remote("reader-settings", {
	version: 2,
	params: {},
	hostAddress: () => Server(),
	admission: obj({}),
	state: { selected: ProviderChoices, providers: arr(ProviderInfo), globalTools: ThingId },
	methods: { select: method(SelectProvider) },
	ticks: { edit: { gives: ["select"] } },
});

export const WebRequests = webPlugin.remote("requests", {
	version: 2,
	params: {},
	hostAddress: () => Server(),
	admission: obj({}),
	state: {},
	methods: {
		search: method(SearchInput, SearchAnswer),
		searchMany: method(SearchBatch, Searches),
		fetch: method(FetchInput, Page),
		fetchMany: method(FetchBatch, Pages),
	},
});
