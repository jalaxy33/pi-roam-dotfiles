import { allow, constant, deny, type FacetHost, method, type PiRoamPrincipal } from "@earendil-works/pi-roam/v1";
import { callerKey, OneThing, OwnerAccess } from "@earendil-works/pi-roam/v1/server";
import { WebProviders } from "./contract.server.ts";
import { WebTools } from "./contract.ts";
import { ProviderChoices, ProviderSettings, SelectProvider } from "./own.ts";
import { webPlugin } from "./plugin.ts";
import { defaults, providerFor, providerOptions } from "./providers.ts";

// Keep the original document and store names so the owner's previous opt-in survives.
const Choice = webPlugin.document("reader", {
	version: 2,
	schema: ProviderChoices,
	initial: () => ({ ...defaults }),
	migrate: (old) => ({ search: "firecrawl", fetch: old.hosted === true ? "firecrawl" : "local" }),
	persist: true,
	checkpointWhen: () => true,
});

export const ProviderStore = webPlugin.local("reader-store", {
	version: 2,
	params: {},
	members: { selected: ProviderChoices, select: method(SelectProvider) },
});

const VIEW = allow({});
const EDIT = allow({ granted: ["edit"] });

export function serveProviderSettings(host: FacetHost<PiRoamPrincipal>) {
	host.serve(ProviderStore, (_params, self) => {
		const choice = self.document(Choice);
		const providers = self.registry(WebProviders);
		return {
			selected: choice,
			select: ({ tool, id }, ctx) =>
				choice.change((draft) => {
					// Validate at commit, not against the options a page saw earlier.
					providerFor(providers.value, tool, id);
					draft[tool] = id;
					return null;
				}, ctx),
		};
	});

	host.serve(
		ProviderSettings,
		(_params, _principal, _admitted, self) => {
			const store = self.get(ProviderStore, {});
			return {
				selected: store.selected,
				providers: self.derive([self.registry(WebProviders)], ([index]) => providerOptions(index)),
				globalTools: self.get(OneThing, { kind: WebTools.name }).thing,
				select: (args, ctx) => store.select(args, ctx),
			};
		},
		{
			admit: (_params, principal, self) => {
				if (principal.kind !== "person") return constant(deny("web: people only"));
				const access = self.get(OwnerAccess, { callerKey: callerKey(principal) });
				return self.derive([access.owner], ([owner]) => (owner ? EDIT : VIEW));
			},
		},
	);
}
