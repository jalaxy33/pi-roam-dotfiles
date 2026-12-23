import assert from "node:assert/strict";
import { it } from "node:test";
import { checkValue } from "@earendil-works/pi-roam/v1";
import { FetchArgs, SearchArgs } from "../own.ts";
import { deepseek } from "../providers/deepseek.ts";
import { firecrawl } from "../providers/firecrawl.ts";
import { searchWeb } from "../search.ts";

it("rejects oversized batches and result limits at the tool boundary", () => {
	assert.ok(checkValue(SearchArgs, { queries: [] }));
	assert.ok(checkValue(SearchArgs, { queries: Array(9).fill("test") }));
	assert.ok(checkValue(SearchArgs, { query: "test", limit: 21 }));
	assert.ok(checkValue(FetchArgs, { urls: Array(11).fill("https://example.test/") }));
});

it("passes provider-specific time filters and enforces include and exclude domains on returned URLs", async (t) => {
	for (const key of ["FIRECRAWL_API_KEY", "DEEPSEEK_API_KEY"]) {
		const previous = process.env[key];
		process.env[key] = "test";
		t.after(() => {
			if (previous === undefined) delete process.env[key];
			else process.env[key] = previous;
		});
	}
	t.mock.method(Date, "now", () => Date.UTC(2026, 0, 8));
	const query = "news";
	const options = { query, recencyFilter: "week", domainFilter: ["Example.org", "-ads.example.org"] } as const;
	const hits = ["notexample.org", "ads.example.org", "sub.ads.example.org", "docs.example.org", "example.org"]
		.map((host) => ({ url: `https://${host}/` }));
	const requests = t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
		const body = JSON.parse(String(init.body));
		if (url === "https://api.firecrawl.dev/v2/search") {
			assert.deepEqual(body, { query, limit: 5, sources: ["web"], tbs: "qdr:w", includeDomains: ["example.org"] });
			return Response.json({ success: true, data: { web: hits } });
		}
		assert.equal(url, "https://api.deepseek.com/v1/tools/search");
		assert.equal(body.query, "news (site:example.org) -site:ads.example.org after:2026-01-01");
		return Response.json({ results: hits });
	});
	for (const engine of [firecrawl, deepseek]) {
		const signal = AbortSignal.timeout(2000);
		const input = { ...options, domainFilter: [...options.domainFilter] };
		const answer = await searchWeb(engine, input, signal);
		assert.deepEqual(answer.results.map((row) => row.url), hits.slice(-2).map((row) => row.url));
		await assert.rejects(searchWeb(engine, { query, domainFilter: ["example.org OR site:other.org"] }, signal), /domain names/);
	}
	assert.equal(requests.mock.callCount(), 2);
});
