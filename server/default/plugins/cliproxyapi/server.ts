import {
	arr,
	type Ctx,
	contribute,
	constant,
	defineFacet,
	epochOf,
	eq,
	EpochMs,
	invalid,
	json,
	map,
	method,
	obj,
	type PiRoamPrincipal,
	queries,
	query,
	reportError,
	str,
	ThingId,
	unknown,
} from "@earendil-works/pi-roam/v1";
import { flowOf } from "@earendil-works/pi-roam/v1/auth";
import {
	DEFAULT_PROMPT_CACHE,
	ModelsRefreshedAt,
	PromptCache,
	ProviderId,
} from "@earendil-works/pi-roam/v1/providers";
import { CredentialFlows, saveSignInCredential } from "@earendil-works/pi-roam/v1/server/auth";
import {
	modelInfo,
	ModelDefinitions,
	ModelRows,
	modelRows,
	setPromptCache,
} from "@earendil-works/pi-roam/v1/server/providers";
import { Secrets } from "@earendil-works/pi-roam/v1/server/secrets";
import {
	ConfigFiles,
	configFile,
	defineConfigFile,
	makeThing,
	thingServer,
	Things,
} from "@earendil-works/pi-roam/v1/server";
import { CliproxyProvider, CPA_NAME, CPA_PROVIDER } from "./contract.ts";
import { messages } from "./messages.ts";
import { cliproxyPlugin } from "./plugin.ts";

const StoredConfig = obj({
	provider: ThingId,
	baseUrl: str(),
	token: str(),
	models: arr(map(unknown())),
	refreshedAt: EpochMs,
});

const Configs = cliproxyPlugin.table("configs", {
	version: 1,
	columns: {
		provider: ThingId,
		baseUrl: str(),
		token: str(),
		models: json(arr(map(unknown())), { version: 1 }),
		refreshedAt: EpochMs,
	},
	key: ["provider"],
});

const Store = cliproxyPlugin.local("store", {
	version: 1,
	params: {},
	members: {
		config: queries(StoredConfig, { one: obj({ provider: ThingId }) }),
		put: method(obj({ provider: ThingId, baseUrl: str(), token: str(), models: arr(map(unknown())), refreshedAt: EpochMs })),
		remove: method(obj({ provider: ThingId })),
	},
});

const Listing = cliproxyPlugin.local("listing", {
	version: 1,
	params: { provider: ProviderId },
	members: { rows: ModelRows, refreshedAt: ModelsRefreshedAt },
});

const PromptCacheValue = cliproxyPlugin.thingValue(CliproxyProvider, "prompt-cache", {
	version: 1,
	schema: PromptCache,
	empty: DEFAULT_PROMPT_CACHE,
});

const ENV_PREFIX = "env:";

const SyncFile = defineConfigFile({
	name: "cliproxyapi.json",
	format: "jsonc",
	schema: obj({ baseUrl: str({ min: 1, max: 2000 }), apiKey: str({ min: 1, max: 4000 }) }),
	display: { "/baseUrl": "value", "/apiKey": "present" },
	reporters: [],
});

const FileSync = cliproxyPlugin.local("file-sync", { version: 1, params: {}, members: {} });

function envRefName(ref: string): string | undefined {
	const trimmed = ref.trim();
	const braced = /^\$\{?([A-Za-z_][A-Za-z0-9_]*)\}?$/.exec(trimmed);
	if (braced !== null) return braced[1];
	if (/^[A-Za-z_][A-Za-z0-9_]*$/.test(trimmed)) return trimmed;
	return undefined;
}

function envKey(ref: string): string {
	const name = envRefName(ref);
	if (name === undefined) throw invalid("args", "cliproxyapi: apiKey must be an environment variable name or $NAME");
	const value = process.env[name];
	if (value === undefined || value === "") {
		throw invalid("args", `cliproxyapi: environment variable ${name} is not set`);
	}
	return value;
}

async function keyOfRow(thing: ThingId, row: { token: string }, ctx: Ctx<PiRoamPrincipal>): Promise<string> {
	if (row.token.startsWith(ENV_PREFIX)) return envKey(row.token.slice(ENV_PREFIX.length));
	const secrets = await ctx.get(Secrets, {});
	return readSecretKey(secrets, thing, row.token);
}

async function syncFromFile(
	things: { pi: (args: object, ctx: object) => Promise<ThingId> } & never,
	store: { put: (args: object, ctx: Ctx<PiRoamPrincipal>) => Promise<unknown> } & never,
	value: { baseUrl: string; apiKey: string },
	ctx: Ctx<PiRoamPrincipal>,
): Promise<void> {
	const pi = await things.pi({}, ctx);
	const made = await makeThing(
		things as never,
		{ name: CliproxyProvider.name } as never,
		{
			workspace: pi,
			key: "config",
			name: "CLIProxyAPI",
			input: { baseUrl: value.baseUrl, apiKeyRef: value.apiKey },
			by: { kind: "plugin", plugin: cliproxyPlugin.name },
		},
		ctx,
	);
	const baseUrl = normalizeBase(value.baseUrl);
	const key = envKey(value.apiKey);
	const models = await fetchModels(baseUrl, key);
	await store.put(
		{
			provider: made.thing,
			baseUrl,
			token: `${ENV_PREFIX}${value.apiKey.trim()}`,
			models,
			refreshedAt: epochOf(Date.now()),
		},
		ctx,
	);
}

function normalizeBase(raw: string): string {
	let value = raw.trim();
	if (value === "") throw invalid("args", "cliproxyapi: base URL is empty");
	if (!/^https?:\/\//i.test(value)) value = `http://${value}`;
	let url: URL;
	try {
		url = new URL(value);
	} catch {
		throw invalid("args", "cliproxyapi: base URL is not a valid URL");
	}
	if (url.protocol !== "http:" && url.protocol !== "https:") {
		throw invalid("args", "cliproxyapi: base URL must be http or https");
	}
	let path = url.pathname.replace(/\/+$/, "");
	if (path.endsWith("/v1")) path = path.slice(0, -3);
	else if (path.endsWith("/backend-api")) path = path.slice(0, -"/backend-api".length);
	url.pathname = path || "/";
	url.search = "";
	url.hash = "";
	return url.toString().replace(/\/$/, "");
}

function extractKey(credential: unknown): string {
	if (
		credential !== null &&
		typeof credential === "object" &&
		typeof (credential as { key?: unknown }).key === "string" &&
		(credential as { key: string }).key.trim() !== ""
	) {
		return (credential as { key: string }).key;
	}
	throw invalid("args", "cliproxyapi: sign-in gave no API key");
}

function extractEfforts(model: Record<string, unknown>): string[] {
	const efforts: string[] = [];
	const raw = model.supported_reasoning_levels;
	if (!Array.isArray(raw)) return efforts;
	for (const entry of raw) {
		const effort = typeof entry === "string" ? entry : entry && typeof entry === "object" ? (entry as { effort?: unknown }).effort : "";
		const value = String(effort ?? "").trim().toLowerCase();
		if (value !== "" && !efforts.includes(value)) efforts.push(value);
	}
	return efforts;
}

function positiveInt(...values: unknown[]): number | undefined {
	for (const value of values) {
		if (typeof value === "number" && Number.isFinite(value) && value > 0) return Math.trunc(value);
	}
	return undefined;
}

function mapModel(raw: Record<string, unknown>, baseUrl: string): Record<string, unknown> | null {
	const id = String(raw.slug ?? raw.id ?? "").trim();
	if (id === "") return null;
	if (String(raw.visibility ?? "").trim().toLowerCase() === "hide") return null;

	const efforts = extractEfforts(raw);
	const reasoning = efforts.some((effort) => effort !== "none");
	const input: string[] = [];
	const rawInput = raw.input_modalities;
	if (Array.isArray(rawInput)) {
		for (const modality of rawInput) {
			const value = String(modality ?? "").trim().toLowerCase();
			if ((value === "text" || value === "image") && !input.includes(value)) input.push(value);
		}
	}
	if (!input.includes("text")) input.unshift("text");

	const definition: Record<string, unknown> = {
		id,
		name: String(raw.display_name ?? raw.name ?? id),
		api: "openai-responses",
		provider: CPA_PROVIDER,
		baseUrl: `${baseUrl}/v1`,
		reasoning,
		input,
		cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
		contextWindow: positiveInt(raw.max_context_window, raw.context_window) ?? 128000,
		maxTokens:
			positiveInt(raw.max_tokens, raw.max_output_tokens, raw.max_completion_tokens) ?? 16384,
	};

	if (efforts.length > 0) {
		const levels = ["off", "minimal", "low", "medium", "high", "xhigh", "max"] as const;
		const map: Record<string, string | null> = {};
		for (const level of levels) {
			if (level === "off") map.off = efforts.includes("none") ? "none" : null;
			else map[level] = efforts.includes(level) ? level : null;
		}
		definition.thinkingLevelMap = map;
	}

	const compat: Record<string, boolean> = {};
	if (reasoning && raw.supports_reasoning_effort_updates === true) compat.supportsMidConvoEffort = true;
	if (String(raw.apply_patch_tool_type ?? "").trim().toLowerCase() === "freeform") {
		compat.supportsOpenAIGrammarTools = true;
	}
	if (Object.keys(compat).length > 0) definition.compat = compat;
	return definition;
}

async function fetchModels(baseUrl: string, apiKey: string): Promise<Array<Record<string, unknown>>> {
	const url = `${baseUrl}/v1/models?client_version=pi`;
	let response: Response;
	try {
		response = await fetch(url, {
			headers: {
				Authorization: `Bearer ${apiKey}`,
				Accept: "application/json",
				"User-Agent": "pi-roam-cliproxyapi",
			},
			signal: AbortSignal.timeout(30_000),
		});
	} catch (error) {
		throw invalid("args", `cliproxyapi: models request failed: ${error instanceof Error ? error.message : String(error)}`);
	}
	if (!response.ok) {
		throw invalid("args", `cliproxyapi: models request failed: HTTP ${response.status}`);
	}
	let payload: unknown;
	try {
		payload = await response.json();
	} catch {
		throw invalid("args", "cliproxyapi: models response is not JSON");
	}
	const rawModels =
		payload && typeof payload === "object" && Array.isArray((payload as { models?: unknown }).models)
			? (payload as { models: unknown[] }).models
			: payload && typeof payload === "object" && Array.isArray((payload as { data?: unknown }).data)
				? (payload as { data: unknown[] }).data
				: [];
	const models: Array<Record<string, unknown>> = [];
	const seen = new Set<string>();
	for (const raw of rawModels) {
		if (raw === null || typeof raw !== "object") continue;
		const mapped = mapModel(raw as Record<string, unknown>, baseUrl);
		if (mapped === null) continue;
		const id = String(mapped.id);
		if (seen.has(id)) continue;
		seen.add(id);
		models.push(mapped);
	}
	if (models.length === 0) throw invalid("args", "cliproxyapi: no visible chat models returned");
	return models;
}

async function readSecretKey(secrets: { get: Function }, thing: ThingId, token: string): Promise<string> {
	const bytes = (await secrets.get({ thing, token })) as Uint8Array;
	try {
		const decoded = new TextDecoder().decode(bytes);
		const parsed = JSON.parse(decoded) as unknown;
		return extractKey(parsed);
	} catch (error) {
		if (error instanceof Error && error.message.startsWith("cliproxyapi:")) throw error;
		throw invalid("args", "cliproxyapi: stored credential is unreadable");
	} finally {
		bytes.fill(0);
	}
}

const flow = flowOf(CliproxyProvider);

export default defineFacet((host, self) => {
	self.contribute(ConfigFiles, [SyncFile]);
	host.serve(FileSync, (_params, object) => {
		const file = configFile(object, SyncFile);
		const state = object.follow(file.attach);
		const things = object.get(Things, {});
		const store = object.get(Store, {});
		let queue: Promise<void> = Promise.resolve();
		object.on(state, ({ value }, ctx) => {
			const layer = value.layers.pi;
			const now = layer.kind === "read" ? layer.value : layer.kind === "unreadable" ? layer.held?.value : undefined;
			if (now === undefined) return;
			queue = queue
				.then(() => syncFromFile(things as never, store as never, now, ctx))
				.catch((error: unknown) => reportError("cliproxyapi: config file sync", error, ctx));
		});
		return {};
	});
	contribute(host, cliproxyPlugin.id("file-sync-held"), (object) => void object.get(FileSync, {}));
	self.contribute(CredentialFlows, [
		{
			flow,
			methods: [{ method: "api_key", label: messages.message("apiKeyMethod") }],
			failures: "own",
			run: async (interaction) => {
				const key = await interaction.prompt({ type: "secret", message: "CLIProxyAPI API key" });
				return { type: "api_key", key };
			},
		},
	]);

	host.serve(Store, (_params, object) => {
		const rows = object.table(Configs);
		const config = object.queries(
			rows,
			{
				map: ({ provider, baseUrl, token, models, refreshedAt }) => ({
					provider,
					baseUrl,
					token,
					models,
					refreshedAt,
				}),
			},
			{
				one: ({ provider }: { provider: ThingId }) =>
					query(Configs).where((row) => eq(row.provider, provider)),
			},
		);
		return {
			config,
			put: (
				{ provider, baseUrl, token, models, refreshedAt }: {
					provider: ThingId;
					baseUrl: string;
					token: string;
					models: Array<Record<string, unknown>>;
					refreshedAt: EpochMs;
				},
				ctx: Ctx<PiRoamPrincipal>,
			) =>
				object.tx(async (tx) => {
					tx.put(rows, { provider, baseUrl, token, models: models as never, refreshedAt });
					return null;
				}, ctx),
			remove: ({ provider }: { provider: ThingId }, ctx: Ctx<PiRoamPrincipal>) =>
				object.tx(async (tx) => {
					tx.delete(rows, { provider });
					return null;
				}, ctx),
		};
	});

	host.serve(Listing, ({ provider }, object) => {
		const store = object.get(Store, {});
		const config = object.liveQuery(store.config.one, { provider }, { first: 1 });
		return {
			rows: modelRows(
				object,
				object.derive([config], ([{ rows }]) =>
					(rows[0]?.models ?? []).map((model) => modelInfo(model as never)),
				),
			),
			refreshedAt: object.derive(
				[config],
				([{ rows }]): ModelsRefreshedAt =>
					rows[0] === undefined
						? { kind: "never" }
						: { kind: "refreshed", at: rows[0].refreshedAt },
			),
		};
	});

	self.contribute(ModelDefinitions, [
		{
			kind: CliproxyProvider.name,
			definition: async (provider, model, ctx) => {
				const store = await ctx.get(Store, {});
				const found = (await store.config.one.page({ provider }, 1, ctx)).items[0];
				const definition = found?.models.find(
					(one) => one !== null && typeof one === "object" && (one as { id?: unknown }).id === model,
				);
				return (definition ?? undefined) as never;
			},
		},
	]);

	thingServer(host, CliproxyProvider, {
		values: [PromptCacheValue],
		implement: ({ thing, self: object, caller }) => {
			const listing = object.get(Listing, { provider: thing });
			const promptCache = PromptCacheValue.at(object, thing);
			return {
				info: constant({
					providerType: CPA_PROVIDER,
					providerName: CPA_NAME,
					method: "api_key" as const,
					status: "signedIn" as const,
					catalog: { kind: "listed" as const },
				}),
				models: object.list("models", listing.rows).value,
				authorize: async (_args, ctx) => {
					const store = await ctx.get(Store, {});
					const found = (await store.config.one.page({ provider: thing }, 1, ctx)).items[0];
					if (found === undefined) throw invalid("args", "cliproxyapi: provider has no configuration");
					const key = await keyOfRow(thing, found, ctx);
					return { auth: { apiKey: key }, source: "API key" };
				},
				signInAgain: async ({ attempt }, ctx) => {
					if ((caller as { kind?: string }).kind !== "person" || (caller as { person?: string }).person === undefined) {
						throw invalid("args", "cliproxyapi: a person signs in");
					}
					const store = await ctx.get(Store, {});
					const found = (await store.config.one.page({ provider: thing }, 1, ctx)).items[0];
					if (found === undefined) throw invalid("args", "cliproxyapi: provider has no configuration");
					const secrets = await ctx.get(Secrets, {});
					const { token, metadata } = await saveSignInCredential(
						{
							person: (caller as { person: never }).person,
							attempt,
							flow,
							thing,
							binding: "unbound",
						},
						(credential) => ({ value: credential, metadata: { key: extractKey(credential) } }),
						ctx,
					);
					const key = (metadata as { key: string }).key;
					let models: Array<Record<string, unknown>>;
					try {
						models = await fetchModels(found.baseUrl, key);
					} catch (error) {
						await secrets.remove({ thing, token }, ctx).catch(() => undefined);
						throw error;
					}
					await store.put(
						{ provider: thing, baseUrl: found.baseUrl, token, models, refreshedAt: epochOf(Date.now()) },
						ctx,
					);
					if (found.token !== token) await secrets.remove({ thing, token: found.token }, ctx).catch(() => undefined);
					return null;
				},
				modelsRefreshedAt: object.derive([listing.refreshedAt], ([at]) => at),
				refreshModels: async (_args, ctx) => {
					const store = await ctx.get(Store, {});
					const found = (await store.config.one.page({ provider: thing }, 1, ctx)).items[0];
					if (found === undefined) throw invalid("args", "cliproxyapi: provider has no configuration");
					const key = await keyOfRow(thing, found, ctx);
					const models = await fetchModels(found.baseUrl, key);
					await store.put(
						{ provider: thing, baseUrl: found.baseUrl, token: found.token, models, refreshedAt: epochOf(Date.now()) },
						ctx,
					);
					return null;
				},
				promptCache: promptCache.value,
				setPromptCache: (change, ctx) => setPromptCache(promptCache, change, ctx),
			};
		},
		making: async ({ thing, input, by }, ctx) => {
			const baseUrl = normalizeBase(input.baseUrl);
			if (input.apiKeyRef !== undefined) {
				const ref = input.apiKeyRef.trim();
				const key = envKey(ref);
				const models = await fetchModels(baseUrl, key);
				await (await ctx.get(Store, {})).put(
					{ provider: thing, baseUrl, token: `${ENV_PREFIX}${ref}`, models, refreshedAt: epochOf(Date.now()) },
					ctx,
				);
				return;
			}
			if ((by as { kind?: string }).kind !== "person" || (by as { person?: string }).person === undefined) {
				throw invalid("args", "cliproxyapi: a person adds a provider");
			}
			if (input.attempt === undefined) throw invalid("args", "cliproxyapi: sign in to add a provider");
			const secrets = await ctx.get(Secrets, {});
			const { token, metadata } = await saveSignInCredential(
				{
					person: (by as { person: never }).person,
					attempt: input.attempt,
					flow,
					thing,
					binding: "unbound",
				},
				(credential) => ({ value: credential, metadata: { key: extractKey(credential) } }),
				ctx,
			);
			const key = (metadata as { key: string }).key;
			let models: Array<Record<string, unknown>>;
			try {
				models = await fetchModels(baseUrl, key);
			} catch (error) {
				await secrets.remove({ thing, token }, ctx).catch(() => undefined);
				throw error;
			}
			await (await ctx.get(Store, {})).put(
				{ provider: thing, baseUrl, token, models, refreshedAt: epochOf(Date.now()) },
				ctx,
			);
		},
		deleted: async (thing, ctx) => {
			await (await ctx.get(Store, {})).remove({ provider: thing }, ctx);
		},
	});
});
