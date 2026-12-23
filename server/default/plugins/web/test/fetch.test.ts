import assert from "node:assert/strict";
import dns from "node:dns";
import http from "node:http";
import { syncBuiltinESMExports } from "node:module";
import { Readable } from "node:stream";
import { it } from "node:test";
import type { PageReader } from "../contract.server.ts";
import { fetchPage } from "../fetch.ts";
import { readText } from "../http.ts";
import { localReader } from "../providers/local.ts";

it("resolves article links against the final URL without following them", async (t) => {
	const html = '<title>A &amp; B</title><nav>Menu</nav><main><h2>Changes</h2><a href="feature">Read me.</a>' +
		"<script>ignore()</script></main>";
	const get = t.mock.method(http, "get", (url: URL, _options: object, reply: (res: Readable) => void) => {
		const redirect = url.pathname === "/start";
		const stream = Readable.from([Buffer.from(html)]);
		reply(Object.assign(stream, {
			statusCode: redirect ? 302 : 200,
			headers: redirect ? { location: "/docs/article" } : { "content-type": "text/html; charset=utf-8" },
		}));
		return stream;
	});
	assert.deepEqual(await fetchPage(localReader, "http://example.test/start", AbortSignal.timeout(1000)), {
		url: "http://example.test/docs/article",
		title: "A & B",
		content: "## Changes\n[Read me.](http://example.test/docs/feature)",
		truncated: false,
	});
	assert.equal(get.mock.callCount(), 2);
});

it("strips private fragments before invoking any provider, including on redirects", async () => {
	const visits: string[] = [];
	const read: PageReader = async (url) => {
		visits.push(url.href);
		return visits.length === 1
			? { kind: "redirect", location: "/next?view=1#private" }
			: { kind: "text", content: "Done" };
	};
	await fetchPage(read, "https://example.org/start#secret", AbortSignal.timeout(1000));
	assert.deepEqual(visits, ["https://example.org/start", "https://example.org/next?view=1"]);
});

it("checks the original URL and every redirect before calling the reader", async () => {
	for (const target of [
		"file:///etc/hosts", "http://user:password@example.org/", "http://localhost./", "http://host.local/",
		"http://127.1/", "http://10.0.0.1/", "http://169.254.169.254/", "https://100.64.0.1/",
		"https://[::1]/", "http://[::ffff:127.0.0.1]/", "https://[fd00::1]/", "http://198.18.5.10/",
	]) {
		const visits: string[] = [];
		const redirect: PageReader = async (url) => {
			visits.push(url.href);
			return { kind: "redirect", location: target };
		};
		await assert.rejects(fetchPage(redirect, target, AbortSignal.timeout(1000)), /public HTTP/);
		await assert.rejects(fetchPage(redirect, "https://example.test/", AbortSignal.timeout(1000)), /public HTTP/);
		assert.deepEqual(visits, ["https://example.test/"]);
	}
});

it("rejects synthetic and private DNS answers at the socket, including mixed results", async (t) => {
	let address = "198.18.5.50";
	const lookup = t.mock.method(dns, "lookup", (_host: string, options: dns.LookupOptions,
		done: (err: null, addresses: dns.LookupAddress[] | string, family?: number) => void) => {
		if (options.all) done(null, [{ address: "8.8.8.8", family: 4 }, { address, family: 4 }]);
		else done(null, address, 4);
	});
	// The filtering agent imports the named DNS binding, not the default module object.
	syncBuiltinESMExports();
	t.after(() => {
		lookup.mock.restore();
		syncBuiltinESMExports();
	});
	for (address of ["198.18.5.50", "192.168.1.1"]) {
		await assert.rejects(fetchPage(localReader, "https://example.test/", AbortSignal.timeout(1000)), /non-public/);
	}
});

it("rejects a non-public final URL reported by a hosted reader without following it", async () => {
	const hosted: PageReader = async () => ({
		kind: "markdown",
		url: "http://127.0.0.1/private",
		title: "Private",
		content: "not for the agent",
	});
	await assert.rejects(fetchPage(hosted, "https://example.test", AbortSignal.timeout(1000)), /public HTTP/);
});

it("keeps the text beyond the preview for local and hosted pages", async () => {
	const url = "https://example.test/article";
	const signal = AbortSignal.timeout(1000);
	const content = "x".repeat(29_999) + "🌐 end";
	const text = `<pre>${content}</pre>`;
	const cases: [PageReader, string][] = [
		[async () => ({ kind: "text", content: text }), text],
		[async () => ({ kind: "html", content: `<article>${content}</article>` }), content],
		[async () => ({ kind: "markdown", url, title: " ", content }), content],
	];
	for (const [read, expected] of cases) {
		const page = await fetchPage(read, url, signal);
		assert.equal(page.truncated, false);
		assert.equal(page.title, url);
		assert.equal(page.content, expected);
	}
});

it("limits the extracted text without splitting a character and still bounds the response stream", async () => {
	const content = "a".repeat(1_999_999) + "🌐 end";
	const read: PageReader = async () => ({ kind: "text", content });
	const page = await fetchPage(read, "https://example.test", AbortSignal.timeout(1000));
	assert.equal(page.content.length, 1_999_999);
	assert.ok(page.content.isWellFormed());
	assert.equal(page.truncated, true);
	await assert.rejects(readText(Readable.from([Buffer.alloc(2 * 1024 * 1024), Buffer.from("1")])), /2 MiB/);
});
