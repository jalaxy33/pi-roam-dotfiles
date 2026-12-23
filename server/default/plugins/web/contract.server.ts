import type { MessageData, TableItem } from "@earendil-works/pi-roam/v1";
import type { ProviderAvailability, SearchHit } from "./contract.ts";
import { webPlugin } from "./plugin.ts";

export interface SearchFilters {
	readonly include: readonly string[];
	readonly exclude: readonly string[];
	readonly recency?: "day" | "week" | "month" | "year";
}

export interface SearchEngine {
	readonly id: string;
	search(query: string, limit: number, signal: AbortSignal, filters?: SearchFilters): Promise<readonly SearchHit[]>;
}

// Readers receive a public HTTP(S) URL without credentials or a fragment. Local readers
// validate the socket address and return each redirect. Hosted readers report the final
// URL if known, otherwise the requested URL, with their Markdown.
export type PageReader = (url: URL, signal: AbortSignal, mode?: "readable" | "raw" | "repo") => Promise<
	| { kind: "redirect"; location: string }
	| { kind: "html" | "text"; content: string }
	| { kind: "document"; title: string; content: string; truncated: boolean }
	| { kind: "markdown"; url: string; title: string; content: string }
>;

export interface WebProvider {
	/** Stable across reloads. Use a plugin-qualified ID, e.g. acme.docs. */
	readonly id: string;
	readonly name: string | MessageData;
	/** A quick local check. Report only the variable name, never a credential. */
	availability?(): ProviderAvailability;
	readonly search?: SearchEngine["search"];
	readonly fetch?: PageReader;
}

export type ProviderIndex = ReadonlyMap<string, TableItem<WebProvider>>;
export const WebProviders = webPlugin.registry<readonly WebProvider[], ProviderIndex>("providers", { version: 1 });
