import assert from "node:assert/strict";
import { it } from "node:test";
import { fetchPage } from "../fetch.ts";
import { jina } from "../providers/jina.ts";

it("reads Jina Markdown with optional authentication and checks the reported source URL", async (t) => {
	const previous = process.env.JINA_API_KEY;
	t.after(() => {
		if (previous === undefined) delete process.env.JINA_API_KEY;
		else process.env.JINA_API_KEY = previous;
	});
	delete process.env.JINA_API_KEY;
	const signal = AbortSignal.timeout(1000);
	const url = "https://example.org/post?lang=zh&v=2";
	const page = { title: "文章", content: "# 文章" };
	let response = Response.json({ code: 200, data: page });
	const calls = t.mock.method(globalThis, "fetch", async (endpoint: string, init: RequestInit) => {
		assert.equal(endpoint, "https://r.jina.ai/" + url);
		assert.equal(init.method, "GET");
		assert.equal(init.redirect, "error");
		assert.equal(init.signal, signal);
		const headers = new Headers(init.headers);
		assert.equal(headers.get("accept"), "application/json");
		assert.equal(headers.get("x-respond-with"), "markdown");
		assert.equal(headers.get("authorization"), process.env.JINA_API_KEY ? "Bearer fixture" : null);
		return response;
	});
	const read = () => fetchPage(jina.fetch, url + "#private", signal);
	assert.deepEqual(await read(), { ...page, url, truncated: false });
	process.env.JINA_API_KEY = "fixture";
	response = Response.json({ code: 200, data: { ...page, url: "https://example.org/final" } });
	assert.equal((await read()).url, "https://example.org/final");
	response = Response.json({ code: 200, data: { ...page, url: "http://127.0.0.1/" } });
	await assert.rejects(read(), /public HTTP/);
	response = Response.json({ code: 200, data: { content: " " } });
	await assert.rejects(read(), /invalid Jina/);
	await assert.rejects(fetchPage(jina.fetch, "https://localhost/", signal), /public HTTP/);
	await assert.rejects(fetchPage(jina.fetch, url, AbortSignal.abort()), { name: "AbortError" });
	assert.equal(calls.mock.callCount(), 4);
});
