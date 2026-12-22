import { defineFacet, type Provider } from "@earendil-works/pi-roam/v1";
import { openAIResponsesApi } from "@earendil-works/pi-roam/v1/worker";
import { thingHarness } from "@earendil-works/pi-roam/v1/worker/harness";
import { ModelProviderCode } from "@earendil-works/pi-roam/v1/worker/providers";
import { CliproxyProvider, CPA_NAME, CPA_PROVIDER } from "./contract.ts";

let streams: ReturnType<typeof openAIResponsesApi> | undefined;

function provider(): Provider {
	const api = (streams ??= openAIResponsesApi());
	return {
		id: CPA_PROVIDER,
		name: CPA_NAME,
		auth: { apiKey: { name: "API key", resolve: async () => undefined } },
		chatApis: ["openai-responses"],
		getModels: () => [],
		stream: (model, context, options) => api.stream(model, context, options),
		streamSimple: (model, context, options) => api.streamSimple(model, context, options),
	};
}

export default defineFacet((_host, self) => {
	thingHarness(self, CliproxyProvider);
	self.contribute(ModelProviderCode, [{ kind: CliproxyProvider.name, load: async () => provider() }]);
});
