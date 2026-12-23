import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import http from "node:http";
import { Readable } from "node:stream";
import { it } from "node:test";
import { fetchPage } from "../fetch.ts";
import { localReader } from "../providers/local.ts";

// A small, self-contained PDF with a shared font and text stream. No fixture downloads.
function sample(pages: number) {
	const commands = "BT /F1 12 Tf 20 40 Td (Web tools sample) Tj ET\n";
	const kids = Array.from({ length: pages }, (_, i) => `${i + 5} 0 R`);
	const objects = [
		"<< /Type /Catalog /Pages 2 0 R >>",
		`<< /Type /Pages /Kids [${kids.join(" ")}] /Count ${pages} >>`,
		"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
		`<< /Length ${commands.length} >>\nstream\n${commands}endstream`,
		...kids.map(() => "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 250 120] /Resources << /Font << /F1 3 0 R >> >> /Contents 4 0 R >>"),
	];
	let doc = "%PDF-1.4\n";
	const offsets = ["0000000000 65535 f "];
	for (const [i, object] of objects.entries()) {
		offsets.push(String(doc.length).padStart(10, "0") + " 00000 n ");
		doc += `${i + 1} 0 obj\n${object}\nendobj\n`;
	}
	const xref = doc.length;
	doc += `xref\n0 ${offsets.length}\n${offsets.join("\n")}\ntrailer\n<< /Size ${offsets.length} /Root 1 0 R >>\n`;
	return Buffer.from(doc + `startxref\n${xref}\n%%EOF\n`);
}

it("detects a PDF by its bytes, refuses raw mode and labels the first 100 pages locally", async (t) => {
	const url = "http://example.test/file";
	const signal = AbortSignal.timeout(5000);
	t.mock.method(http, "get", (_url: URL, _options: object, reply: (res: Readable) => void) => {
		const stream = Readable.from([sample(101)]);
		reply(Object.assign(stream, { statusCode: 200, headers: { "content-type": "application/octet-stream" } }));
		return stream;
	});
	await assert.rejects(fetchPage(localReader, url, signal, "raw"), /raw mode accepts text only/);
	if (spawnSync("pdftotext", ["-v"]).error) {
		await assert.rejects(fetchPage(localReader, url, signal), /install Poppler/);
		return;
	}
	const page = await fetchPage(localReader, url, signal);
	assert.match(page.content, /^<!-- Page 1 -->\n\nWeb tools sample/);
	assert.match(page.content, /<!-- Page 100 -->/);
	assert.doesNotMatch(page.content, /Page 101/);
	assert.equal(page.truncated, true);
});
