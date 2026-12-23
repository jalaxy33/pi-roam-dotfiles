import { invalid } from "@earendil-works/pi-roam/v1";
import type { PageReader } from "../contract.server.ts";
import { readBytes } from "../http.ts";
import { pdfText } from "../pdf.ts";
import { openPublic } from "../public-http.ts";
import { readRepository } from "../repository.ts";

export const localReader: PageReader = async (url, signal, mode) => {
	if (mode === "repo") return readRepository(url, signal);
	const response = await openPublic(url, signal);
	try {
		const { statusCode = 0, headers } = response;
		if ([301, 302, 303, 307, 308].includes(statusCode) && headers.location) {
			return { kind: "redirect", location: headers.location };
		}
		if (statusCode < 200 || statusCode >= 300) throw invalid("args", `web: page returned HTTP ${statusCode}`);
		if (headers["content-encoding"] && headers["content-encoding"] !== "identity") {
			throw invalid("args", "web: the page did not honor the request for uncompressed text");
		}
		const contentType = headers["content-type"] ?? "";
		const type = contentType.split(";")[0].trim().toLowerCase();
		const html = type === "text/html" || type === "application/xhtml+xml";
		const bytes = await readBytes(response);
		if (type === "application/pdf" || bytes.subarray(0, 5).toString() === "%PDF-") {
			if (mode === "raw") throw invalid("args", "web: raw mode accepts text only; use readable for PDF");
			return pdfText(bytes, signal);
		}
		const text = type.startsWith("text/") || /^application\/(?:json|xml|javascript|yaml|toml|[^;]+\+(?:json|xml))$/.test(type);
		if (!html && !text) throw invalid("args", "web: unsupported content type; expected HTML, text, JSON or PDF");
		const charset = /charset\s*=\s*["']?([^;"'\s]+)/i.exec(contentType)?.[1];
		const content = new TextDecoder(charset).decode(bytes);
		return { kind: html ? "html" : "text", content };
	} finally {
		response.destroy();
	}
};
