import {
	checkValue,
	type FacetHost,
	type FacetSelf,
	invalid,
	keyedEntries,
	type PiRoamPrincipal,
} from "@earendil-works/pi-roam/v1";
import { type ProviderIndex, type WebProvider, WebProviders } from "./contract.server.ts";
import { ProviderAvailability, WEB_TOOLS, type WebTool } from "./contract.ts";
import { messages } from "./messages.ts";
import { ProviderInfo } from "./own.ts";
import { anysearch } from "./providers/anysearch.ts";
import { brave } from "./providers/brave.ts";
import { deepseek } from "./providers/deepseek.ts";
import { exa } from "./providers/exa.ts";
import { firecrawl } from "./providers/firecrawl.ts";
import { jina } from "./providers/jina.ts";
import { localReader } from "./providers/local.ts";
import { searxng } from "./providers/searxng.ts";
import { tavily } from "./providers/tavily.ts";

const local = { id: "local", name: messages.message("local"), fetch: localReader };
export const defaults = { search: firecrawl.id, fetch: local.id };

export function registerProviders(host: FacetHost<PiRoamPrincipal>, self: FacetSelf) {
	host.serve(WebProviders, {
		compose(table, { report }) {
			const entries = table.flatMap(({ value, ...source }) =>
				value.flatMap((provider) => {
					if (checkValue(ProviderInfo, describe(provider, "ready"))) {
						report({ message: "Invalid web provider metadata or no supported tools", plugins: [source.plugin] });
						return [];
					}
					return [{ ...source, value: provider }];
				}),
			);
			const index = keyedEntries(entries, (provider) => ({ [provider.id]: provider }), report);
			if (index.size === entries.length) return index;

			// A conflict must not silently redirect queries or URLs to a different plugin.
			const unique = new Map(index);
			for (const [id, group] of Map.groupBy(entries, ({ value }) => value.id)) {
				if (group.length > 1) unique.delete(id);
			}
			return unique;
		},
	});
	self.contribute(WebProviders, [local, firecrawl, deepseek, tavily, anysearch, jina, exa, brave, searxng]);
}

function availabilityOf(provider: WebProvider): ProviderAvailability {
	try {
		const status = provider.availability ? provider.availability() : "ready";
		return checkValue(ProviderAvailability, status) ? "unavailable" : status;
	} catch {
		// A provider's credential check may throw with sensitive details.
		return "unavailable";
	}
}

function describe(provider: WebProvider, availability: ProviderAvailability): ProviderInfo {
	return {
		id: provider.id,
		name: provider.name,
		tools: WEB_TOOLS.filter((tool) => typeof provider[tool] === "function"),
		availability,
	};
}

export function providerOptions(index: ProviderIndex) {
	return Array.from(index.values(), ({ value }) => describe(value, availabilityOf(value)));
}

function supports<K extends WebTool>(
	provider: WebProvider | undefined,
	tool: K,
): provider is WebProvider & Required<Pick<WebProvider, K>> {
	return typeof provider?.[tool] === "function";
}

export function providerFor<K extends WebTool>(index: ProviderIndex, tool: K, id: string) {
	const provider = index.get(id)?.value;
	if (supports(provider, tool)) {
		const status = availabilityOf(provider);
		if (status === "ready") return provider;
		if (typeof status === "object") {
			throw invalid("args", `web: set ${status.missingKey} on the Pi Roam server to use ${id}`, {
				message: messages.message("missingKey", id, status.missingKey),
			});
		}
	}
	throw invalid("args", `web: ${id} unavailable for ${tool}; choose a provider in Global settings → Agent tools → Web tools`, {
		message: messages.message("unavailable", id),
	});
}
