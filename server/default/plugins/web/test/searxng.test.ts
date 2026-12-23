import assert from "node:assert/strict";
import https from "node:https";
import { Readable } from "node:stream";
import { it } from "node:test";
import { searxng } from "../providers/searxng.ts";
import { searchWeb } from "../search.ts";

it("restricts the configured SearXNG instance to public URLs and refuses redirects", async (t) => {
	const previous = process.env.SEARXNG_BASE_URL;
	t.after(() => {
		if (previous === undefined) delete process.env.SEARXNG_BASE_URL;
		else process.env.SEARXNG_BASE_URL = previous;
	});
	delete process.env.SEARXNG_BASE_URL;
	const signal = AbortSignal.timeout(1000);
	const query = "a & b";
	const url = "https://docs.example.org/article";
	const rows = [{ title: "Title", url, content: "Text" }, { url: "https://example.net/" }];
	let statusCode = 200;
	const get = t.mock.method(https, "get", (target: URL, options: https.RequestOptions, reply: (res: Readable) => void) => {
		assert.ok(options.agent);
		assert.equal(options.signal, signal);
		assert.equal(target.origin + target.pathname, "https://search.example.org/prefix/search");
		assert.equal(target.searchParams.get("format"), "json");
		assert.equal(target.searchParams.get("time_range"), "month");
		assert.equal(target.searchParams.get("q"), query + " (site:example.org)");
		const stream = Readable.from([Buffer.from(JSON.stringify({ results: rows }))]);
		reply(Object.assign(stream, { statusCode, headers: { location: "https://other.example.org/" } }));
		return stream;
	});
	const run = () => searchWeb(searxng, { query, domainFilter: ["example.org"], recencyFilter: "month" }, signal);
	assert.deepEqual(searxng.availability(), { missingKey: "SEARXNG_BASE_URL" });
	for (const base of ["file:///foo", "https://localhost/", "http://10.0.0.1", "https://a:b@test.example/", "https://a.test/?key=x"]) {
		process.env.SEARXNG_BASE_URL = base;
		assert.equal(searxng.availability(), "unavailable");
		await assert.rejects(run(), /SEARXNG_BASE_URL/);
	}
	assert.equal(get.mock.callCount(), 0);
	process.env.SEARXNG_BASE_URL = "https://search.example.org/prefix/";
	assert.equal(searxng.availability(), "ready");
	assert.deepEqual(await run(), { engine: "searxng", results: [{ url, title: "Title", snippet: "Text" }] });
	statusCode = 302;
	await assert.rejects(run(), { message: "web: SearXNG returned HTTP 302" });
	assert.equal(get.mock.callCount(), 2);
});
