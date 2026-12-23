import assert from "node:assert/strict";
import { join } from "node:path";
import { it } from "node:test";
import { BACKGROUND_CONTEXT as context, defineFacet, withAbortSignal } from "@earendil-works/pi-roam/v1";
import { ids, kindServer, owner } from "@earendil-works/pi-roam/v1/testing";
import { type WebProvider, WebProviders } from "../contract.server.ts";
import { WebTools } from "../contract.ts";
import { ProviderSettings, WebRequests } from "../own.ts";
import { webPlugin } from "../plugin.ts";
import server from "../server.ts";

const root = join(import.meta.dirname, "..");
const fixture = (providers: readonly WebProvider[]) =>
	defineFacet((_host, self) => self.contribute(WebProviders, providers));

it("discovers new capabilities, dispatches independently and never replaces a removed provider", async (t) => {
	const world = await kindServer({ name: webPlugin.name, root, server }, WebTools, context, [
		{ name: "acme", facet: fixture([]) },
	]);
	t.after(() => world.close());
	const admin = await owner(world, context);
	const worker = { kind: "worker", session: ids.session("s1") } as const;
	const url = "https://example.test/article";
	const attempts = t.mock.method(globalThis, "fetch", async () => assert.fail("unexpected fallback"));

	await world.host.root(async (ctx) => {
		const settings = await ctx.get(ProviderSettings, {});
		const select = settings.select!;
		assert.equal(settings.providers.value.some((p) => p.id.startsWith("acme.")), false);
		await world.world.reload("acme", context, fixture([
			{
				id: "acme.index",
				name: "Index",
				search: async (query) => [{ title: query, url, snippet: "Snippet" }],
			},
			{
				id: "acme.reader",
				name: "Reader",
				fetch: async () => ({ kind: "text", content: "Article" }),
			},
			{
				id: "acme.offline",
				name: "Offline",
				availability: () => { throw new Error("private error"); },
				fetch: async () => assert.fail("unavailable reader invoked"),
			},
		]));
		const options = settings.providers.value.filter((p) => p.id.startsWith("acme."));
		assert.deepEqual(options, [
			{ id: "acme.index", name: "Index", tools: ["search"], availability: "ready" },
			{ id: "acme.reader", name: "Reader", tools: ["fetch"], availability: "ready" },
			{ id: "acme.offline", name: "Offline", tools: ["fetch"], availability: "unavailable" },
		]);
		await assert.rejects(select({ tool: "fetch", id: "acme.index" }, ctx), /unavailable/);
		await assert.rejects(select({ tool: "search", id: "acme.reader" }, ctx), /unavailable/);
		await assert.rejects(select({ tool: "fetch", id: "acme.offline" }, ctx), /unavailable/);
		await Promise.all([
			select({ tool: "search", id: "acme.index" }, ctx),
			select({ tool: "fetch", id: "acme.reader" }, ctx),
		]);
		assert.deepEqual(settings.selected.value, { search: "acme.index", fetch: "acme.reader" });

		await world.host.root(async (call) => {
			const web = await call.get(WebRequests, {});
			assert.deepEqual(await web.search({ query: "News" }, call), {
				engine: "acme.index",
				results: [{ title: "News", url, snippet: "Snippet" }],
			});
			assert.equal((await web.fetch({ url }, call)).content, "Article");
			await world.world.reload("acme", context, fixture([]));
			await assert.rejects(web.search({ query: "News" }, call), /acme.index unavailable/);
			await assert.rejects(web.fetch({ url }, call), /acme.reader unavailable/);
		}, context, { principal: worker });

		assert.deepEqual(settings.selected.value, { search: "acme.index", fetch: "acme.reader" });
		await assert.rejects(select({ tool: "fetch", id: "acme.reader" }, ctx), /unavailable/);
		await select({ tool: "fetch", id: "local" }, ctx);
		assert.equal(settings.selected.value.search, "acme.index");
	}, context, { principal: admin });
	assert.equal(attempts.mock.callCount(), 0);
});

it("cancels active searches without starting the rest of a paid batch", async (t) => {
	const stop = new AbortController();
	const started: string[] = [];
	const pending = fixture([{
		id: "acme",
		name: "Test search",
		search: async (query, _limit, signal) => {
			started.push(query);
			if (started.length === 3) stop.abort();
			signal.throwIfAborted();
			return new Promise((_, reject) => signal.addEventListener("abort", () => reject(signal.reason), { once: true }));
		},
	}]);
	const world = await kindServer({ name: webPlugin.name, root, server }, WebTools, context, [
		{ name: "acme", facet: pending },
	]);
	t.after(() => world.close());
	await world.host.root(async (ctx) => {
		const settings = await ctx.get(ProviderSettings, {});
		await settings.select!({ tool: "search", id: "acme" }, ctx);
	}, context, { principal: await owner(world, context) });
	const principal = { kind: "worker", session: ids.session("s1") } as const;
	await world.host.root(async (ctx) => {
		const web = await ctx.get(WebRequests, {});
		await assert.rejects(web.searchMany({ queries: ["a", "b", "c", "d"] }, withAbortSignal(stop.signal, ctx)));
	}, context, { principal });
	assert.deepEqual(started, ["a", "b", "c"]);
});

it("refuses a conflicting ID instead of sending URLs to the first plugin in load order", async (t) => {
	const collision = fixture([{ id: "local", name: "Other", fetch: async () => assert.fail("wrong reader") }]);
	const world = await kindServer({ name: webPlugin.name, root, server }, WebTools, context, [
		{ name: "acme", facet: collision },
	]);
	t.after(() => world.close());
	assert.ok(world.world.errors.some((error) => error.kind === "registry_conflict"));
	const principal = { kind: "worker", session: ids.session("s1") } as const;
	await world.host.root(async (ctx) => {
		const web = await ctx.get(WebRequests, {});
		await assert.rejects(web.fetch({ url: "https://example.test/" }, ctx), /local unavailable/);
	}, context, { principal });
});
