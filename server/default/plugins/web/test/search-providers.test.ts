import assert from "node:assert/strict";
import { afterEach, beforeEach, it } from "node:test";
import { anysearch } from "../providers/anysearch.ts";
import { brave } from "../providers/brave.ts";
import { exa } from "../providers/exa.ts";
import { tavily } from "../providers/tavily.ts";
import { searchWeb } from "../search.ts";

const keys = ["ANYSEARCH_API_KEY", "BRAVE_API_KEY", "EXA_API_KEY", "TAVILY_API_KEY"];
const saved = new Map(keys.map((key) => [key, process.env[key]]));
beforeEach(() => {
	for (const key of keys) delete process.env[key];
});
afterEach(() => {
	for (const [key, value] of saved) {
		if (value === undefined) delete process.env[key];
		else process.env[key] = value;
	}
});

const query = "新闻 & updates";
const url = "https://docs.example.org/news";
const hit = { url, title: "News", snippet: "Relevant text" };
const input = { query, limit: 20, domainFilter: ["example.org", "-ads.example.org"], recencyFilter: "week" as const };

it("requires the right credential before contacting a paid search provider", async (t) => {
	const calls = t.mock.method(globalThis, "fetch", async () => assert.fail("unexpected request"));
	for (const provider of [tavily, exa, brave]) {
		const key = provider.id.toUpperCase() + "_API_KEY";
		assert.deepEqual(provider.availability(), { missingKey: key });
		await assert.rejects(searchWeb(provider, input, AbortSignal.timeout(1000)), new RegExp(key));
	}
	assert.equal(calls.mock.callCount(), 0);
});

it("maps Tavily results, Exa text and Brave web hits without sending a key to the wrong API", async (t) => {
	process.env.TAVILY_API_KEY = "tv";
	process.env.EXA_API_KEY = "ex";
	process.env.BRAVE_API_KEY = "br";
	t.mock.method(Date, "now", () => Date.UTC(2026, 0, 8));
	const signal = AbortSignal.timeout(1000);
	const requests = t.mock.method(globalThis, "fetch", async (endpoint: string, init: RequestInit) => {
		assert.equal(init.signal, signal);
		assert.equal(init.redirect, "error");
		const headers = new Headers(init.headers);
		const item = { title: hit.title, url };
		if (endpoint === "https://api.tavily.com/search") {
			assert.equal(init.method, "POST");
			assert.equal(headers.get("authorization"), "Bearer tv");
			assert.deepEqual(JSON.parse(String(init.body)), {
				query, max_results: 20, search_depth: "basic", include_answer: false, include_raw_content: false,
				time_range: "week", include_domains: ["example.org"], exclude_domains: ["ads.example.org"],
			});
			return Response.json({ results: [{ ...item, content: hit.snippet, raw_content: "omit" }, null] });
		}
		assert.equal(headers.has("authorization"), false);
		if (endpoint === "https://api.exa.ai/search") {
			assert.equal(init.method, "POST");
			assert.equal(headers.get("x-api-key"), "ex");
			assert.deepEqual(JSON.parse(String(init.body)), {
				query, numResults: 20, type: "auto", contents: { text: { maxCharacters: 1000 } },
				startPublishedDate: "2026-01-01T00:00:00.000Z",
				includeDomains: ["example.org"], excludeDomains: ["ads.example.org"],
			});
			return Response.json({ results: [{ ...item, text: hit.snippet }] });
		}
		assert.equal(init.method, "GET");
		assert.equal(headers.get("x-subscription-token"), "br");
		const request = new URL(endpoint);
		assert.equal(request.origin + request.pathname, "https://api.search.brave.com/res/v1/web/search");
		assert.equal(request.searchParams.get("q"), `${query} (site:example.org) -site:ads.example.org`);
		assert.equal(request.searchParams.get("freshness"), "pw");
		assert.equal(request.searchParams.get("count"), "20");
		return Response.json({ web: { results: [{ ...item, description: hit.snippet }] } });
	});
	for (const provider of [tavily, exa, brave]) {
		assert.equal(provider.availability(), "ready");
		assert.deepEqual(await searchWeb(provider, input, signal), { engine: provider.id, results: [hit] });
	}
	assert.equal(requests.mock.callCount(), 3);
});

it("caps AnySearch at ten, supports anonymous calls and never retries a rejected key anonymously", async (t) => {
	t.mock.method(Date, "now", () => Date.UTC(2026, 0, 8));
	const signal = AbortSignal.timeout(1000);
	const calls = t.mock.method(globalThis, "fetch", async (endpoint: string, init: RequestInit) => {
		assert.equal(endpoint, "https://api.anysearch.com/v1/search");
		assert.equal(init.redirect, "error");
		assert.deepEqual(JSON.parse(String(init.body)), {
			query: `${query} (site:example.org) -site:ads.example.org after:2026-01-01`, max_results: 10,
		});
		const auth = new Headers(init.headers).get("authorization");
		if (auth === null) {
			return Response.json({ code: 0, data: { results: [{ url, title: hit.title, content: hit.snippet }] } });
		}
		assert.equal(auth, "Bearer fixture");
		return Response.json({ code: -1, message: "sensitive details" });
	});
	assert.deepEqual(await searchWeb(anysearch, input, signal), { engine: "anysearch", results: [hit] });
	process.env.ANYSEARCH_API_KEY = "fixture";
	await assert.rejects(searchWeb(anysearch, input, signal), { message: "web: AnySearch search failed" });
	assert.equal(calls.mock.callCount(), 2);
});
