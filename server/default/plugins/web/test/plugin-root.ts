import { execFileSync } from "node:child_process";
import { cp, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import type { TestContext } from "node:test";

// A dev install puts Roam's built-in plugins below this plugin. Roam refuses nested roots.
export async function pluginRoot(t: TestContext) {
	const source = join(import.meta.dirname, "..");
	const modules = join(source, "node_modules");
	const paths = execFileSync("npm", ["ls", "--offline", "--all", "--parseable", "--omit=dev", "--omit=peer"], {
		cwd: source,
		encoding: "utf8",
	});
	const runtime = new Set(paths.trim().split(/\r?\n/));
	// Include the scope directory of each installed @scope/package.
	for (const path of [...runtime]) runtime.add(dirname(path));
	const plugins = await mkdtemp(join(tmpdir(), "web-tools-"));
	t.after(() => rm(plugins, { recursive: true, force: true }));
	const root = join(plugins, "web");
	await cp(source, root, { recursive: true, filter: (path) => dirname(path) !== modules || runtime.has(path) });
	return root;
}
