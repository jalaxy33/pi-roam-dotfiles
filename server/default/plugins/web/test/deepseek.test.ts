import assert from "node:assert/strict";
import { after, beforeEach, it } from "node:test";
import { fetchPage } from "../fetch.ts";
import { deepseek } from "../providers/deepseek.ts";

const previous = process.env.DEEPSEEK_API_KEY;
beforeEach(() => {
	process.env.DEEPSEEK_API_KEY = "test-key";
});
after(() => {
	if (previous === undefined) delete process.env.DEEPSEEK_API_KEY;
	else process.env.DEEPSEEK_API_KEY = previous;
});

it("reports a missing key without making requests", async (t) => {
	delete process.env.DEEPSEEK_API_KEY;
	const requests = t.mock.method(globalThis, "fetch", async () => assert.fail("unexpected request"));
	assert.deepEqual(deepseek.availability(), { missingKey: "DEEPSEEK_API_KEY" });
	await assert.rejects(deepseek.search("test", 1, AbortSignal.timeout(1000)), /DEEPSEEK_API_KEY/);
	assert.equal(requests.mock.callCount(), 0);
});

it("preserves ranked snippets and reads Markdown with the same credential, without sending fragments", async (t) => {
	const signal = AbortSignal.timeout(1000);
	const url = "https://example.org/article?lang=zh";
	const query = "使用队列 site:example.org";
	const hit = { title: "队列", url, snippet: "示例" };
	const calls = t.mock.method(globalThis, "fetch", async (endpoint: string, init: RequestInit) => {
		assert.equal(init.method, "POST");
		assert.equal(init.redirect, "error");
		assert.equal(init.signal, signal);
		assert.equal(new Headers(init.headers).get("authorization"), "Bearer test-key");
		const body = JSON.parse(String(init.body));
		if (endpoint === "https://api.deepseek.com/v1/tools/search") {
			assert.deepEqual(body, { query, count: 3, need_content: false });
			return Response.json({ results: [{ ...hit, summary: "longer", content: "unused" }, null] });
		}
		assert.equal(endpoint, "https://api.deepseek.com/v1/tools/fetch");
		assert.deepEqual(body, { url });
		return Response.json({ title: hit.title, content: "# 队列" });
	});
	assert.equal(deepseek.availability(), "ready");
	assert.deepEqual(await deepseek.search(query, 3, signal), [hit]);
	assert.deepEqual(await fetchPage(deepseek.fetch, `${url}#private`, signal), {
		url, title: hit.title, content: "# 队列", truncated: false,
	});
	assert.equal(calls.mock.callCount(), 2);
});

it("distinguishes empty results from failures and bounds untrusted response bodies", async (t) => {
	let response = Response.json({ results: [] });
	const requests = t.mock.method(globalThis, "fetch", async () => response);
	const search = () => deepseek.search("test", 1, AbortSignal.timeout(1000));
	assert.deepEqual(await search(), []);
	response = new Response("private error details", { status: 402 });
	await assert.rejects(search(), { message: "web: DeepSeek returned HTTP 402" });
	response = new Response("private non-JSON details");
	await assert.rejects(search(), { message: "web: invalid DeepSeek response" });
	response = Response.json({ title: "missing content" });
	await assert.rejects(deepseek.fetch(new URL("https://example.org"), AbortSignal.timeout(1000)), /invalid DeepSeek fetch/);
	response = new Response(Buffer.alloc(2 * 1024 * 1024 + 1));
	await assert.rejects(search(), /exceeds 2 MiB/);
	await assert.rejects(deepseek.search("test", 1, AbortSignal.abort()), { name: "AbortError" });
	assert.equal(requests.mock.callCount(), 5);
});
