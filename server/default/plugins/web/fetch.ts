import { invalid } from "@earendil-works/pi-roam/v1";
import type { PageReader } from "./contract.server.ts";
import { publicPageUrl, requestUrl } from "./fetch-policy.ts";
import { htmlPage } from "./html-page.ts";
import { clipText, titleOrUrl } from "./text.ts";

export const MAX_CHARS = 2_000_000;

export async function fetchPage(
	read: PageReader,
	value: string,
	signal: AbortSignal,
	mode: Parameters<PageReader>[2] = "readable",
	limit = MAX_CHARS,
) {
	let url = requestUrl(value);
	for (let hop = 0; hop <= 5; hop++) {
		if (!url) throw invalid("args", "web: expected a public HTTP(S) URL without credentials");
		signal.throwIfAborted();
		const page = await read(url, signal, mode);
		if (page.kind === "redirect") {
			url = requestUrl(page.location, url);
			continue;
		}
		const source = page.kind === "markdown" ? publicPageUrl(page.url) : url;
		if (!source) throw invalid("args", "web: the reader did not return a public HTTP(S) URL");
		const { title, content, truncated } = page.kind === "html" && mode !== "raw"
			? htmlPage(page.content, source, limit)
			: {
					title: "title" in page ? page.title : "",
					content: clipText(page.content, limit),
					truncated: page.content.length > limit || (page.kind === "document" && page.truncated),
				};
		return { url: source.href, title: titleOrUrl(title, source.href), content, truncated };
	}
	throw invalid("args", "web: too many redirects");
}
