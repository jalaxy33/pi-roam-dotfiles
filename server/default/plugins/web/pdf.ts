import { execFile } from "node:child_process";
import { invalid } from "@earendil-works/pi-roam/v1";

const MAX_PAGES = 100;

// Use pipes, not paths. The extractor never gets the source URL or the server's API keys.
export async function pdfText(bytes: Buffer, signal: AbortSignal) {
	signal.throwIfAborted();
	const text = await new Promise<string>((resolve, reject) => {
		const child = execFile(
			"pdftotext",
			["-enc", "UTF-8", "-l", String(MAX_PAGES + 1), "-", "-"],
			{ signal, timeout: 15_000, killSignal: "SIGKILL", maxBuffer: 8 * 1024 * 1024, env: { PATH: process.env.PATH } },
			(error, stdout) => {
				if (!error) resolve(stdout);
				else if (error.code === "ENOENT") reject(invalid("args", "web: install Poppler (pdftotext) on the server"));
				else reject(invalid("args", "web: PDF extraction failed or exceeded its limits"));
			},
		);
		// If Poppler exits early, report the process failure rather than an unhandled EPIPE.
		child.stdin?.on("error", () => {}).end(bytes);
	});
	const pages = text.replace(/\f$/, "").split("\f");
	const content = pages.slice(0, MAX_PAGES).flatMap((page, index) =>
		page.trim() ? [`<!-- Page ${index + 1} -->\n\n${page.trim()}`] : [],
	).join("\n\n");
	if (!content) throw invalid("args", "web: PDF contains no extractable text; OCR is not enabled");
	return { kind: "document" as const, title: "", content, truncated: pages.length > MAX_PAGES };
}
