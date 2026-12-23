import assert from "node:assert/strict";
import { it } from "node:test";
import type { SearchEngine } from "../contract.server.ts";
import { firecrawl } from "../providers/firecrawl.ts";
import { searchWeb } from "../search.ts";

it("applies the same query, URL and result bounds to another engine", async () => {
	const signal = new AbortController().signal;
	const hit = { url: "https://example.com/page", title: "Result", snippet: "Snippet" };
	const engine: SearchEngine = {
		id: "fixture",
		async search(query, limit, abort) {
			assert.equal(query, "test");
			assert.equal(limit, 1);
			assert.equal(abort, signal);
			return [{ ...hit, url: "javascript:alert(1)" }, hit, { ...hit, url: "https://example.com/extra" }];
		},
	};
	assert.deepEqual(await searchWeb(engine, { query: " test ", limit: 1 }, signal), {
		engine: "fixture",
		results: [hit],
	});
	await assert.rejects(searchWeb(engine, { query: " " }, signal), /non-empty/);
});

it("does not surface non-public or credential-bearing search hits as sources", async () => {
	const urls = [
		"http://127.0.0.1/", "https://host.internal/", "https://10.0.0.1/private",
		"https://user:password@example.org/", "https://example.org/guide#details",
	];
	const engine: SearchEngine = {
		id: "fixture",
		search: async () => urls.map((url) => ({ url, title: "", snippet: "" })),
	};
	const { results } = await searchWeb(engine, { query: "guide", limit: 1 }, AbortSignal.timeout(1000));
	assert.deepEqual(results.map((row) => row.url), ["https://example.org/guide#details"]);
});

it("counts distinct URLs in rank order and uses the URL for an empty title", async () => {
	const url = "https://example.org/docs";
	const first = { url, title: " \n ", snippet: "Top result" };
	const second = { url: `${url}?v=2`, title: "New version", snippet: "Next result" };
	const engine: SearchEngine = {
		id: "fixture",
		search: async () => [
			{ ...first, url: "https://EXAMPLE.ORG:443/guide/../docs" },
			{ ...first, snippet: "Duplicate" },
			second,
			{ ...second, url: `${url}?v=3` },
		],
	};
	const result = await searchWeb(engine, { query: "docs", limit: 2 }, AbortSignal.timeout(1000));
	assert.deepEqual(result.results, [{ ...first, title: url }, second]);
});

it("only sends a search request, maps Firecrawl hits and never exposes the error body", async (t) => {
	const previous = process.env.FIRECRAWL_API_KEY;
	t.after(() => {
		if (previous === undefined) delete process.env.FIRECRAWL_API_KEY;
		else process.env.FIRECRAWL_API_KEY = previous;
	});
	process.env.FIRECRAWL_API_KEY = "test-key";
	const signal = new AbortController().signal;
	const url = "https://example.org/page";
	const web = [{ title: "Page", url, description: "Excerpt", markdown: "Not requested" }];
	let response = Response.json({ success: true, data: { web } });
	t.mock.method(globalThis, "fetch", async (endpoint: string, init: RequestInit) => {
		assert.equal(endpoint, "https://api.firecrawl.dev/v2/search");
		assert.equal(init.redirect, "error");
		assert.equal(new Headers(init.headers).get("authorization"), "Bearer test-key");
		assert.deepEqual(JSON.parse(String(init.body)), { query: "test", limit: 5, sources: ["web"] });
		return response;
	});
	const search = () => searchWeb(firecrawl, { query: "test" }, signal);
	assert.deepEqual(await search(), {
		engine: "firecrawl",
		results: [{ title: "Page", url, snippet: "Excerpt" }],
	});
	response = new Response("test-key", { status: 429 });
	await assert.rejects(search(), { message: "web: Firecrawl returned HTTP 429" });
	delete process.env.FIRECRAWL_API_KEY;
	await assert.rejects(search(), /FIRECRAWL_API_KEY/);
});
