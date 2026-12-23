import assert from "node:assert/strict";
import http from "node:http";
import { Readable } from "node:stream";
import { it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { TEST_MODEL_PROVIDER, testHarness, testServer } from "@earendil-works/pi-roam/v1/testing";
import { fauxAssistantMessage, fauxText, fauxToolCall } from "@earendil-works/pi-roam/v1/worker";
import { pluginRoot } from "./plugin-root.ts";

it("lets a Code Mode script verify the end of a long page in a single read", async (t) => {
	const root = await pluginRoot(t);
	const server = await testServer({ plugins: [root, TEST_MODEL_PROVIDER] }, context);
	t.after(() => server.close(context));
	const harness = await testHarness(server, { plugins: [root] }, context);
	t.after(() => harness.close(context));
	const get = t.mock.method(http, "get", (_url: URL, _options: object, reply: (res: Readable) => void) => {
		const stream = Readable.from([Buffer.from("a".repeat(1_999_997) + "END")]);
		reply(Object.assign(stream, { statusCode: 200, headers: { "content-type": "text/plain" } }));
		return stream;
	});

	const code = `
		const page = await tools.web__tools__fetch({ url: "http://example.test/report" });
		return { end: page.content.slice(-3), length: page.content.length, truncated: page.truncated };
	`;
	harness.respond([
		fauxAssistantMessage([fauxToolCall("codemode", { code })], { stopReason: "toolUse" }),
		fauxAssistantMessage([fauxText("Done.")]),
	]);
	await harness.ask("Check the last three characters.", context);
	const result = harness.results()[0];
	assert.equal(result.isError, false, result.text);
	assert.deepEqual(JSON.parse(result.text.slice(result.text.indexOf("{"))), {
		end: "END",
		length: 2_000_000,
		truncated: false,
	});
	assert.equal(get.mock.callCount(), 1);
});
