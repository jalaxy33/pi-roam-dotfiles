import http, { type IncomingMessage } from "node:http";
import https from "node:https";
import { invalid } from "@earendil-works/pi-roam/v1";
import { useAgent } from "request-filtering-agent";

export function openPublic(url: URL, signal: AbortSignal, upload?: Buffer) {
	const client = url.protocol === "https:" ? https : http;
	const headers = {
		"Accept-Encoding": "identity",
		"User-Agent": "Pi Roam Web tools",
		...(upload && {
			"Content-Type": "application/x-git-upload-pack-request",
			Accept: "application/x-git-upload-pack-result",
			"Content-Length": upload.length,
		}),
	};
	// Validate the socket's actual DNS results, not a separate lookup. A proxy's
	// synthetic address is not evidence that its final destination is public.
	const agent = useAgent(url.href);
	return new Promise<IncomingMessage>((resolve, reject) => {
		const options = { signal, headers, agent };
		const request = upload
			? client.request(url, { ...options, method: "POST" }, resolve)
			: client.get(url, options, resolve);
		request.on("error", (error) => {
			// Do not return the rejected address or DNS name to the agent.
			if (error.message.startsWith("DNS lookup ") && error.message.includes("is not allowed")) {
				reject(
					invalid(
						"args",
						"web: DNS returned a non-public address. For public sites on a fake-IP network, the owner can " +
							"choose a hosted page reader in Global settings → Agent tools → Web tools.",
					),
				);
			} else {
				reject(error);
			}
		});
		if (upload) request.end(upload);
	});
}
