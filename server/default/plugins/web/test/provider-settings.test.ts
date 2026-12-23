import assert from "node:assert/strict";
import http from "node:http";
import { join } from "node:path";
import { Readable } from "node:stream";
import { it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { ids, kindServer, owner, refused } from "@earendil-works/pi-roam/v1/testing";
import { WebTools } from "../contract.ts";
import { ProviderSettings, WebRequests } from "../own.ts";
import { webPlugin } from "../plugin.ts";
import server from "../server.ts";

it("charges once for equivalent page URLs in a batch and redacts rejected inputs", async (t) => {
	const previous = process.env.DEEPSEEK_API_KEY;
	t.after(() => {
		if (previous === undefined) delete process.env.DEEPSEEK_API_KEY;
		else process.env.DEEPSEEK_API_KEY = previous;
	});
	process.env.DEEPSEEK_API_KEY = "fixture";
	const world = await kindServer({ name: webPlugin.name, root: join(import.meta.dirname, ".."), server }, WebTools, context);
	t.after(() => world.close());
	const admin = await owner(world, context);
	await world.host.root(async (ctx) => {
		const settings = await ctx.get(ProviderSettings, {});
		await settings.select!({ tool: "fetch", id: "deepseek" }, ctx);
	}, context, { principal: admin });
	const calls: string[] = [];
	t.mock.method(globalThis, "fetch", async (_endpoint: string, init: RequestInit) => {
		calls.push(JSON.parse(String(init.body)).url);
		return Response.json({ title: "Article", content: "Public" });
	});
	const principal = { kind: "worker", session: ids.session("s1") } as const;
	await world.host.root(async (ctx) => {
		const web = await ctx.get(WebRequests, {});
		const result = await web.fetchMany({ urls: [
			"https://example.org/news#private", "https://EXAMPLE.org:443/news#other",
			"https://user:fake-password@example.org/news", "https://example.org/news?v=2",
		] }, ctx);
		assert.deepEqual(calls, ["https://example.org/news", "https://example.org/news?v=2"]);
		assert.equal(result.urls.length, 3);
		assert.ok("error" in result.urls[1]);
		assert.doesNotMatch(JSON.stringify(result), /fake-password|#private|#other/);
	}, context, { principal });
});

it("keeps fetch local until an owner opts in, then remembers the choice without automatic fallback", async (t) => {
	const previous = process.env.FIRECRAWL_API_KEY;
	t.after(() => {
		if (previous === undefined) delete process.env.FIRECRAWL_API_KEY;
		else process.env.FIRECRAWL_API_KEY = previous;
	});
	process.env.FIRECRAWL_API_KEY = "fixture";
	const root = join(import.meta.dirname, "..");
	const world = await kindServer({ name: webPlugin.name, root, server }, WebTools, context);
	t.after(() => world.close());
	const admin = await owner(world, context);
	const editor = await world.person("Editor");
	const worker = { kind: "worker", session: ids.session("s1") } as const;
	const choose = (id: string) =>
		world.host.root(
			async (ctx) => (await ctx.get(ProviderSettings, {})).select!({ tool: "fetch", id }, ctx),
			context,
			{ principal: admin },
		);
	await world.host.root(async (ctx) => {
		const settings = await ctx.get(ProviderSettings, {});
		assert.deepEqual(settings.selected.value, { search: "firecrawl", fetch: "local" });
		assert.equal(settings.select, undefined);
		const idsFor = (tool: "search" | "fetch") =>
			settings.providers.value.filter((row) => row.tools.includes(tool)).map((row) => row.id);
		assert.deepEqual(idsFor("search"), ["firecrawl", "deepseek", "tavily", "anysearch", "exa", "brave", "searxng"]);
		assert.deepEqual(idsFor("fetch"), ["local", "firecrawl", "deepseek", "jina"]);
	}, context, { principal: editor });
	await refused(world.host.root(async (ctx) => ctx.get(ProviderSettings, {}), context, { principal: worker }));

	const url = "http://example.test/article";
	const local = t.mock.method(http, "get", (_url: URL, _options: object, reply: (res: Readable) => void) => {
		const stream = Readable.from([Buffer.from("Local")]);
		reply(Object.assign(stream, { statusCode: 200, headers: { "content-type": "text/plain" } }));
		return stream;
	});
	const remote = t.mock.method(globalThis, "fetch", async (endpoint: string, init: RequestInit) => {
		assert.equal(endpoint, "https://api.firecrawl.dev/v2/scrape");
		assert.equal(init.redirect, "error");
		assert.equal(new Headers(init.headers).get("authorization"), "Bearer fixture");
		const body = JSON.parse(String(init.body));
		assert.equal(body.url, url);
		assert.equal(body.storeInCache, false);
		return Response.json({ success: true, data: { markdown: "# Hosted", metadata: { url: `${url}/final` } } });
	});

	await world.host.root(async (ctx) => {
		const web = await ctx.get(WebRequests, {});
		assert.equal((await web.fetch({ url }, ctx)).content, "Local");
		assert.equal(remote.mock.callCount(), 0);
		await choose("firecrawl");
		await assert.rejects(web.fetch({ url, mode: "raw" }, ctx), /select Local/);
		await assert.rejects(web.fetchMany({ urls: [url], mode: "repo" }, ctx), /select Local/);
		assert.equal(remote.mock.callCount(), 0);
		const hosted = await web.fetch({ url: `${url}#fragment` }, ctx);
		assert.equal(hosted.url, `${url}/final`);
		assert.equal(hosted.content, "# Hosted");
	}, context, { principal: worker });

	delete process.env.FIRECRAWL_API_KEY;
	await world.reload();
	await world.host.root(async (ctx) => {
		const web = await ctx.get(WebRequests, {});
		await assert.rejects(web.fetch({ url }, ctx), /FIRECRAWL_API_KEY/);
		assert.equal(local.mock.callCount(), 1);
		await choose("local");
		assert.equal((await web.fetch({ url }, ctx)).content, "Local");
		await assert.rejects(choose("firecrawl"), /FIRECRAWL_API_KEY/);
	}, context, { principal: worker });
	assert.equal(remote.mock.callCount(), 1);
});
