import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import https from "node:https";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable, Writable } from "node:stream";
import { it, type TestContext } from "node:test";
import { fetchPage } from "../fetch.ts";
import { localReader } from "../providers/local.ts";

function mirror(t: TestContext, template: string) {
	const previous = process.env.PI_WEB_GITHUB_MIRROR;
	process.env.PI_WEB_GITHUB_MIRROR = template;
	t.after(() => {
		if (previous === undefined) delete process.env.PI_WEB_GITHUB_MIRROR;
		else process.env.PI_WEB_GITHUB_MIRROR = previous;
	});
}

const repo = (url: string) => fetchPage(localReader, url, AbortSignal.timeout(5000), "repo");

it("reads a real Git pack through the selected mirror without a checkout or a second origin", async (t) => {
	const cwd = await mkdtemp(join(tmpdir(), "web-repo-"));
	t.after(() => rm(cwd, { recursive: true, force: true }));
	const env = { PATH: process.env.PATH, HOME: cwd, GIT_CONFIG_NOSYSTEM: "1" };
	const git = (...args: string[]) => execFileSync("git", args, { cwd, env });
	git("init", "-q", "-b", "main");
	await mkdir(join(cwd, "src"));
	await writeFile(join(cwd, "README.md"), "# Example");
	await writeFile(join(cwd, "src", "app.ts"), "export const answer = 42;");
	await writeFile(join(cwd, "binary"), Buffer.from([1, 0, 2]));
	git("add", ".");
	const oid = git("rev-parse", ":README.md").toString().trim();
	git("update-index", "--add", "--cacheinfo", `120000,${oid},link`);
	git("-c", "user.name=Test", "-c", "user.email=test@example.org", "commit", "-qm", "fixture");
	mirror(t, "https://mirror.example.org/{{url}}");
	const base = "https://github.com/acme/demo";
	const remote = `https://mirror.example.org/${base}.git`;
	const calls: string[] = [];
	function response(data: Buffer, kind: string) {
		return Object.assign(Readable.from([data]), {
			statusCode: 200, headers: { "content-type": `application/x-git-upload-pack-${kind}` },
		});
	}
	t.mock.method(https, "get", (url: URL, _opts: object, reply: (body: Readable) => void) => {
		calls.push(url.href);
		const refs = git("upload-pack", "--stateless-rpc", "--advertise-refs", ".");
		const stream = response(Buffer.concat([Buffer.from("001e# service=git-upload-pack\n0000"), refs]), "advertisement");
		reply(stream);
		return stream;
	});
	t.mock.method(https, "request", (url: URL, _opts: object, reply: (body: Readable) => void) => {
		calls.push(url.href);
		return new Writable({
			write(input, _encoding, done) {
				const pack = execFileSync("git", ["upload-pack", "--stateless-rpc", "."], { cwd, env, input });
				reply(response(pack, "result"));
				done();
			},
		});
	});
	const root = await repo(base);
	assert.equal(root.url, base);
	assert.match(root.content, /src\//);
	assert.match(root.content, /# Example/);
	assert.deepEqual(calls, [remote + "/info/refs?service=git-upload-pack", remote + "/git-upload-pack"]);
	assert.match((await repo(base + "/tree/main/src")).content, /app\.ts/);
	assert.equal((await repo(base + "/blob/main/src/app.ts")).content, "export const answer = 42;");
	await assert.rejects(repo(base + "/blob/main/binary"), /binary/);
	await assert.rejects(repo(base + "/blob/main/link"), /regular file/);
});

it("refuses unsafe mirrors, non-repository URLs and repository redirects", async (t) => {
	const get = t.mock.method(https, "get", (_url: URL, _opts: object, reply: (body: Readable) => void) => {
		const stream = Object.assign(Readable.from([]), { statusCode: 302, headers: { location: "https://example.org" } });
		reply(stream);
		return stream;
	});
	mirror(t, "https://127.0.0.1/{{url}}");
	await assert.rejects(repo("https://github.com/acme/demo"), /MIRROR/);
	await assert.rejects(repo("https://www.github.com./acme/demo.git"), /MIRROR/);
	await assert.rejects(repo("https://example.org/notes"), /expected a public HTTPS/);
	await assert.rejects(repo("http://example.org/owner/demo.git"), /expected a public HTTPS/);
	await assert.rejects(repo("https://github.com/acme/demo/blob/main/bad%2Fname"), /expected a public HTTPS/);
	assert.equal(get.mock.callCount(), 0);
	await assert.rejects(repo("https://example.org/owner/demo.git"), /without redirects/);
	assert.equal(get.mock.callCount(), 1);
});
