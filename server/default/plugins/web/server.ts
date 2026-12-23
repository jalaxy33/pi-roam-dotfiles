import { allow, constant, type Context, defineFacet, deny, invalid, isChordError } from "@earendil-works/pi-roam/v1";
import { switchesValue } from "@earendil-works/pi-roam/v1/harness";
import { serveToolSwitches } from "@earendil-works/pi-roam/v1/server/harness";
import { WebProviders } from "./contract.server.ts";
import { WEB_TOOLS, WebTools } from "./contract.ts";
import { requestUrl } from "./fetch-policy.ts";
import { fetchPage, MAX_CHARS } from "./fetch.ts";
import { WebRequests } from "./own.ts";
import { webPlugin } from "./plugin.ts";
import { ProviderStore, serveProviderSettings } from "./provider-settings.ts";
import { providerFor, registerProviders } from "./providers.ts";
import { localReader } from "./providers/local.ts";
import { searchWeb } from "./search.ts";

const Switches = webPlugin.thingValue(WebTools, "switches", switchesValue(WEB_TOOLS));

export default defineFacet((host, self) => {
	registerProviders(host, self);
	serveToolSwitches(host, WebTools, WEB_TOOLS, Switches);
	serveProviderSettings(host);
	host.serve(
		WebRequests,
		(_params, _principal, _admitted, own) => {
			const providers = own.registry(WebProviders);
			const { selected } = own.get(ProviderStore, {});
			const engine = () => providerFor(providers.value, "search", selected.value.search);
			const reader = (mode = "readable") => {
				const provider = providerFor(providers.value, "fetch", selected.value.fetch);
				if (mode !== "readable" && provider.fetch !== localReader) {
					throw invalid("args", `web: ${mode} mode requires the owner to select Local for page reading`);
				}
				return provider.fetch.bind(provider);
			};
			return {
				search: (args, ctx) => request(ctx, (signal) => searchWeb(engine(), args, signal)),
				fetch: ({ url, mode }, ctx) => request(ctx, (signal) => fetchPage(reader(mode), url, signal, mode)),
				searchMany: async ({ queries, ...options }, ctx) => {
					const provider = engine();
					const rows = await batch(
						ctx,
						queries,
						async (query, signal) => ({ query, ...(await searchWeb(provider, { query, ...options }, signal)) }),
						(query, error) => ({ query, error }),
					);
					return { queries: rows };
				},
				fetchMany: async ({ urls, mode }, ctx) => {
					// Pin the reader for the whole batch. A settings change cannot reroute queued URLs.
					const read = reader(mode);
					const rows = await batch(
						ctx,
						urls.map((value) => requestUrl(value)?.href ?? value),
						(url, signal, count) => fetchPage(read, url, signal, mode, Math.floor(MAX_CHARS / count)),
						// Preserve the position of invalid input without reflecting credentials in a tool result.
						(url, error) => ({ url: requestUrl(url)?.href ?? "", error }),
					);
					return { urls: rows };
				},
			};
		},
		{ admit: (_, principal) => constant(principal.kind === "worker" ? allow({}) : deny("web: session workers only")) },
	);
});

async function batch<T, E>(
	ctx: Context,
	values: readonly string[],
	run: (value: string, signal: AbortSignal, count: number) => Promise<T>,
	failure: (value: string, message: string) => E,
) {
	const items = [...new Set(values.map((value) => value.trim()))];
	const results: (T | E)[] = [];
	let next = 0;
	async function consume() {
		while (next < items.length) {
			ctx.abortSignal?.throwIfAborted();
			const index = next++;
			const item = items[index];
			try {
				results[index] = await request(ctx, (signal) => run(item, signal, items.length));
			} catch (error) {
				ctx.abortSignal?.throwIfAborted();
				results[index] = failure(item, isChordError(error) ? error.message : "web: request failed");
			}
		}
	}
	await Promise.all(Array.from({ length: Math.min(items.length, 3) }, consume));
	return results;
}

async function request<T>(ctx: Context, run: (signal: AbortSignal) => Promise<T>) {
	const timeout = AbortSignal.timeout(20_000);
	const signal = ctx.abortSignal ? AbortSignal.any([ctx.abortSignal, timeout]) : timeout;
	try {
		signal.throwIfAborted();
		return await run(signal);
	} catch (error) {
		ctx.abortSignal?.throwIfAborted();
		if (isChordError(error)) throw error;
		// Network and parser errors may contain URLs, headers or excerpts of the response.
		if (timeout.aborted) throw invalid("args", "web: request timed out");
		throw invalid("args", "web: request failed; check the address and server network access");
	}
}
