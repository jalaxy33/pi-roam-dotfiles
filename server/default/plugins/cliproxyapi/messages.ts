import { cliproxyPlugin } from "./plugin.ts";

export const messages = cliproxyPlugin.messages({
	en: {
		providerTitle: "CLIProxyAPI",
		providerName: "CLIProxyAPI",
		address: "Base URL",
		addressHint: "http://127.0.0.1:8317",
		addressInvalid: "Enter an http(s) base URL.",
		finishSignIn: "Enter the API key.",
		keyHint: "The key is stored in Pi's secret vault.",
		apiKeyMethod: "API key",
		apiKeyPrompt: "CLIProxyAPI API key",
		signedIn: "Signed in · API key",
		signInNeeded: "Needs an API key",
		couldNotLoad: "Could not load models: {reason}",
	},
});
