import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	bool,
	createHost,
	defineFacet,
	type Facet,
	type Host,
	method,
	obj,
	openStore,
	type PiRoamPrincipal,
	Server,
	sqliteBackend,
} from "@earendil-works/pi-roam/v1";
import { callerKey, openNodeSqliteDatabase } from "@earendil-works/pi-roam/v1/server";
import { webPlugin } from "../plugin.ts";
import { ProviderStore, serveProviderSettings } from "../provider-settings.ts";
import { registerProviders } from "../providers.ts";

const OldStore = webPlugin.local("reader-store", {
	version: 1,
	params: {},
	members: { hosted: bool(), setHosted: method(obj({ on: bool() })) },
});
const old = defineFacet((host) => {
	const choice = webPlugin.document("reader", {
		version: 1,
		schema: obj({ hosted: bool() }),
		initial: () => ({ hosted: false }),
		persist: true,
		checkpointWhen: () => true,
	});
	host.serve(OldStore, (_params, self) => {
		const saved = self.document(choice);
		return {
			hosted: self.derive([saved], ([row]) => row.hosted),
			setHosted: ({ on }, ctx) => saved.change((draft) => {
				draft.hosted = on;
				return null;
			}, ctx),
		};
	});
});
const current = defineFacet((host, self) => {
	registerProviders(host, self);
	serveProviderSettings(host);
});

async function open(path: string, facet: Facet<PiRoamPrincipal>, work: (host: Host<PiRoamPrincipal>) => Promise<void>) {
	const store = await openStore(sqliteBackend(await openNodeSqliteDatabase(path)), context);
	const host = createHost<PiRoamPrincipal>({
		address: Server(), principal: { kind: "server" }, principalKey: callerKey, store,
		onError: (error) => assert.fail(error.kind),
	});
	try {
		await host.load([{ name: webPlugin.name, facet }], context);
		await work(host);
	} finally {
		await host.close(context);
		await store.close(context);
	}
}

it("reopens the saved deepseek provider ID for both tools without a separate plugin or a replacement key", async (t) => {
	const previous = process.env.DEEPSEEK_API_KEY;
	t.after(() => {
		if (previous === undefined) delete process.env.DEEPSEEK_API_KEY;
		else process.env.DEEPSEEK_API_KEY = previous;
	});
	const folder = await mkdtemp(join(tmpdir(), "web-choice-"));
	t.after(() => rm(folder, { recursive: true, force: true }));
	const path = join(folder, "store.db");
	process.env.DEEPSEEK_API_KEY = "fixture";
	await open(path, current, async (host) => {
		const settings = await host.get(ProviderStore, {}, context);
		await settings.select({ tool: "search", id: "deepseek" }, context);
		await settings.select({ tool: "fetch", id: "deepseek" }, context);
	});
	delete process.env.DEEPSEEK_API_KEY;
	await open(path, current, async (host) => {
		const settings = await host.get(ProviderStore, {}, context);
		assert.deepEqual(settings.selected.value, { search: "deepseek", fetch: "deepseek" });
		await assert.rejects(settings.select({ tool: "fetch", id: "deepseek" }, context), /DEEPSEEK_API_KEY/);
	});
});

for (const hosted of [false, true]) {
	it(`migrates persisted hosted=${hosted} without changing where the owner sends URLs`, async (t) => {
		const folder = await mkdtemp(join(tmpdir(), "web-choice-"));
		t.after(() => rm(folder, { recursive: true, force: true }));
		const path = join(folder, "store.db");
		await open(path, old, async (host) => {
			const settings = await host.get(OldStore, {}, context);
			await settings.setHosted({ on: !hosted }, context);
			await settings.setHosted({ on: hosted }, context);
		});
		await open(path, current, async (host) => {
			const settings = await host.get(ProviderStore, {}, context);
			assert.deepEqual(settings.selected.value, { search: "firecrawl", fetch: hosted ? "firecrawl" : "local" });
		});
	});
}
