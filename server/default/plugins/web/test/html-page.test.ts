import assert from "node:assert/strict";
import { it } from "node:test";
import { htmlPage } from "../html-page.ts";

const page = new URL("https://example.org/posts/index.html");

it("keeps heading levels, decoded links and indented code without syntax highlighting markup", () => {
	const { content } = htmlPage(`<head><base href="../guides/"></head>
		<article><h1>Overview</h1><h3>Example</h3>
		<p>See <a href="start?a=1&amp;b=2">the guide</a>.</p>
		<pre><code class="language-js"><span>if (x &lt; 2) {</span>\n  x++;\n}</code></pre></article>`, page, 1000);
	assert.equal(content, [
		"# Overview", "### Example", "See [the guide](https://example.org/guides/start?a=1&b=2).",
		"```js", "if (x < 2) {", "  x++;", "}", "```",
	].join("\n"));
});

it("keeps link labels but drops unsafe destinations and hidden text", () => {
	const { content } = htmlPage(`<main><p><a href="javascript:alert(1)">Script</a>
		<a href="//admin:secret@example.org/">Login</a> <a href="http://127.0.0.1">Local</a></p>
		<span hidden>hidden</span><a href="//example.org/a(b)">[link]</a></main>`, page, 1000);
	assert.equal(content, "Script Login Local\n[\\[link\\]](https://example.org/a%28b%29)");
});

it("does not cut through a link target or leave a code fence open", () => {
	const link = htmlPage('<p>Start</p><a href="/long/destination">Article</a>', page, 20);
	assert.deepEqual(link, { title: "", content: "Start", truncated: true });
	const code = htmlPage("<pre>123456789</pre>", page, 12);
	assert.deepEqual(code, { title: "", content: "```\n1234\n```", truncated: true });
});

it("keeps embedded backtick fences inside code blocks", () => {
	const { content } = htmlPage("<pre><code>```\nexample\n```</code></pre>", page, 1000);
	assert.equal(content, "````\n```\nexample\n```\n````");
});
