import { editor, obj, opt, str } from "@earendil-works/pi-roam/v1";
import { AttemptId } from "@earendil-works/pi-roam/v1/auth";
import { ModelProvider, type ProviderTypeId } from "@earendil-works/pi-roam/v1/providers";
import { messages } from "./messages.ts";
import { cliproxyPlugin } from "./plugin.ts";

export const CPA_PROVIDER = "cliproxyapi" as ProviderTypeId;
export const CPA_NAME = "CLIProxyAPI";

export const CliproxyProvider = cliproxyPlugin.thing("provider", {
	implements: ModelProvider,
	version: 1,
	make: { atLeast: editor, for: "people" },
	ticks: {},
	input: obj({
		baseUrl: str({ min: 1, max: 2000 }),
		attempt: opt(AttemptId),
		apiKeyRef: opt(str({ min: 1, max: 4000 })),
	}),
});

export type CliproxyProviderId = import("@earendil-works/pi-roam/v1").IdOf<typeof CliproxyProvider>;

export const providerTitle = messages.message("providerTitle");
