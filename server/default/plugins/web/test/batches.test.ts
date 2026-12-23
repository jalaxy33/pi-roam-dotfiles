import assert from "node:assert/strict";
import http from "node:http";
import { Readable } from "node:stream";
import { it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { owner, TEST_MODEL_PROVIDER, testHarness, testServer } from "@earendil-works/pi-roam/v1/testing";
import { fauxAssistantMessage, fauxText, fauxToolCall } from "@earendil-works/pi-roam/v1/worker";
import { ProviderSettings } from "../own.ts";
import { pluginRoot } from "./plugin-root.ts";

it("runs both batch tools with only Web installed, deduplicating paid requests and isolating failures", async (t) => {
	const previous = process.env.DEEPSEEK_API_KEY;
	t.after(() => {
		if (previous === undefined) delete process.env.DEEPSEEK_API_KEY;
		else process.env.DEEPSEEK_API_KEY = previous;
	});
	process.env.DEEPSEEK_API_KEY = "fixture";
	const root = await pluginRoot(t);
	const server = await testServer({ plugins: [root, TEST_MODEL_PROVIDER] }, context);
	t.after(() => server.close(context));
	const harness = await testHarness(server, { plugins: [root] }, context);
	t.after(() => harness.close(context));
	const principal = await owner(server, context);
	await server.host.root(async (ctx) => {
		const settings = await ctx.get(ProviderSettings, {});
		const rows = settings.providers.value.filter((p) => p.id === "deepseek");
		assert.deepEqual(rows.map((p) => p.tools), [["search", "fetch"]]);
		await settings.select!({ tool: "search", id: "deepseek" }, ctx);
		assert.deepEqual(settings.selected.value, { search: "deepseek", fetch: "local" });
	}, context, { principal });

	let active = 0;
	let peak = 0;
	const search = t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
		assert.equal(url, "https://api.deepseek.com/v1/tools/search");
		const { query } = JSON.parse(String(init.body));
		peak = Math.max(peak, ++active);
		await new Promise((resolve) => setTimeout(resolve, query === "first" ? 15 : 1));
		active--;
		if (query === "bad") throw new Error("private detail");
		return Response.json({ results: [{ url: "http://example.test/" + query, title: query }] });
	});
	const get = t.mock.method(http, "get", (_url: URL, _options: object, reply: (res: Readable) => void) => {
		const stream = Readable.from([Buffer.from("<p>article</p>")]);
		reply(Object.assign(stream, { statusCode: 200, headers: { "content-type": "text/html" } }));
		return stream;
	});
	const code = `
		const { queries } = await tools.web__tools__search({ queries: ["first", "bad", "third", "fourth", " first "] });
		const url = queries[0].results[0].url;
		const { urls } = await tools.web__tools__fetch({ urls: [url, "http://localhost/", url], mode: "raw" });
		return {
			hits: queries.map(q => q.error || q.results[0].title),
			raw: urls[0].content, pageCount: urls.length, blocked: !!urls[1].error
		};
	`;
	harness.respond([
		fauxAssistantMessage([fauxToolCall("codemode", { code })], { stopReason: "toolUse" }),
		fauxAssistantMessage([fauxText("Done.")]),
	]);
	await harness.ask("Read public results.", context);
	const result = harness.results()[0];
	assert.equal(result.isError, false, result.text);
	assert.deepEqual(JSON.parse(result.text.slice(result.text.indexOf("{"))), {
		hits: ["first", "web: request failed; check the address and server network access", "third", "fourth"],
		raw: "<p>article</p>", pageCount: 2, blocked: true,
	});
	assert.equal(peak, 3);
	assert.equal(search.mock.callCount(), 4);
	assert.equal(get.mock.callCount(), 1);
});
