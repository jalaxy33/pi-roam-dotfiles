import assert from "node:assert/strict";
import { it } from "node:test";
import { BACKGROUND_CONTEXT as context, until } from "@earendil-works/pi-roam/v1";
import { ids, kindServer, runTool, toolNames, within } from "@earendil-works/pi-roam/v1/testing";
import { WebTools } from "../contract.ts";
import { webPlugin } from "../plugin.ts";
import server from "../server.ts";
import { pluginRoot } from "./plugin-root.ts";

it("withdraws each web tool independently and refuses calls offered before it was disabled", async (t) => {
	const root = await pluginRoot(t);
	const host = await kindServer({ name: webPlugin.name, root, server }, WebTools, context);
	t.after(() => host.close());
	const session = ids.session("s1");
	const workspace = await host.workspace(session);
	const editor = await host.person("Editor", workspace);
	const thing = await host.thingIn(workspace, "Web tools", { disabled: [] });

	await host.holding(editor, workspace, thing, async (ref, ctx) => {
		const at = { session, workspace };
		await host.giving(at, [thing], async (part, call, [held]) => {
			assert.deepEqual(toolNames(part), ["web__tools__fetch", "web__tools__search"]);
			await ref.switchTool!({ tool: "search", on: false }, ctx);
			await until(held.ref.disabled!, (off) => off.includes("search"), within("switch off", call));
			await assert.rejects(runTool(part, "web__tools__search", { query: "test" }, call), /switched off/);
		});
		await host.giving(at, [thing], async (part) => assert.deepEqual(toolNames(part), ["web__tools__fetch"]));

		await ref.switchTool!({ tool: "fetch", on: false }, ctx);
		await ref.switchTool!({ tool: "search", on: true }, ctx);
		await host.giving(at, [thing], async (part) => assert.deepEqual(toolNames(part), ["web__tools__search"]));
	});
});
