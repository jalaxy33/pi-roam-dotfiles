import { invalid } from "@earendil-works/pi-roam/v1";
import type { WebProvider } from "../contract.server.ts";
import { record, requestJson } from "../http.ts";

export const jina = {
	id: "jina",
	name: "Jina Reader",

	async fetch(url, signal) {
		const key = process.env.JINA_API_KEY?.trim();
		const { code, data } = await requestJson("Jina", `https://r.jina.ai/${url.href}`, signal, {
			headers: {
				"X-Respond-With": "markdown",
				...(key && { Authorization: `Bearer ${key}` }),
			},
		});
		if ((code !== undefined && code !== 200) || !record(data) || typeof data.content !== "string" || !data.content.trim()) {
			throw invalid("args", "web: invalid Jina Reader response");
		}
		return {
			kind: "markdown",
			url: typeof data.url === "string" ? data.url : url.href,
			title: typeof data.title === "string" ? data.title : "",
			content: data.content,
		};
	},
} satisfies WebProvider;
