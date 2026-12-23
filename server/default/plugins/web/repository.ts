import { invalid, isChordError } from "@earendil-works/pi-roam/v1";
import { fetch as fetchGit, type HttpClient, init, readBlob, readTree, type TreeEntry } from "isomorphic-git";
import { createFsFromVolume, Volume } from "memfs";
import { publicPageUrl } from "./fetch-policy.ts";
import { readBytes } from "./http.ts";
import { openPublic } from "./public-http.ts";

const MAX_ENTRIES = 400;
const MAX_PACK_MIB = 16;

function unsupported(): never {
	throw invalid("args", "web: expected a public HTTPS repository, tree, file or explicit .git URL");
}

function repository(url: URL) {
	if (url.protocol !== "https:" || url.port || url.search) unsupported();
	const host = url.hostname.replace(/\.$/, "").replace(/^www\.github\.com$/, "github.com");
	const parts = url.pathname.slice(1).replace(/\/$/, "").split("/").map((part) => {
		try {
			return decodeURIComponent(part);
		} catch {
			return unsupported();
		}
	});
	if (parts.length < 2 || parts.length > 64 || parts.some((p) => !p || p === "." || p === ".." || /[\x00-\x1f/\\]/.test(p))) {
		unsupported();
	}
	let project = parts.slice(0, 2);
	let rest = parts.slice(2);
	switch (host) {
		case "github.com":
			break;
		case "gitlab.com": {
			const marker = parts.indexOf("-", 2);
			project = marker < 0 ? parts : parts.slice(0, marker);
			rest = marker < 0 ? [] : parts.slice(marker + 1);
			break;
		}
		case "codeberg.org":
		case "gitea.com":
			if (rest[0] === "src" || rest[0] === "raw") {
				if (!["branch", "tag", "commit"].includes(rest[1])) unsupported();
				rest.splice(1, 1);
			}
			break;
		case "bitbucket.org":
			break;
		default:
			if (!parts.at(-1)?.endsWith(".git")) unsupported();
			project = parts;
			rest = [];
	}
	project[project.length - 1] = project[project.length - 1].replace(/\.git$/, "");
	if (!project.every((part) => /^[a-z0-9_~+-][a-z0-9._~+-]*$/i.test(part))) unsupported();
	const [action, ref = "HEAD", ...path] = rest;
	if (rest.length && (rest.length < 2 || !["tree", "blob", "raw", "src"].includes(action))) unsupported();
	if ((action === "blob" || action === "raw") && !path.length) unsupported();
	if (!/^[a-z0-9_][a-z0-9_.+-]*$/i.test(ref) || ref.includes("..")) unsupported();
	const name = project.join("/");
	const origin = `https://${host}/${name}.git`;
	return { remote: host === "github.com" ? githubRemote(origin) : origin, name, ref, path };
}

// Only the server owner can route a public GitHub clone through a mirror. Never retry via another host.
function githubRemote(origin: string) {
	const mirror = process.env.PI_WEB_GITHUB_MIRROR?.trim();
	if (!mirror) return origin;
	const prefix = /^(https:\/\/[^{}?#]+\/)\{\{url\}\}$/.exec(mirror)?.[1];
	const base = prefix && publicPageUrl(prefix);
	if (!base || base.protocol !== "https:") {
		throw invalid("args", "web: PI_WEB_GITHUB_MIRROR must be a public https://host/path/{{url}} template");
	}
	return base.href + origin;
}

// Supply Git's two smart-HTTP requests ourselves: same DNS policy as Local, no redirects,
// no credential helpers, no cookies, no writes to the server's filesystem.
function transport(remote: string, signal: AbortSignal): HttpClient {
	return {
		async request({ url, method, body }) {
			signal.throwIfAborted();
			const target = publicPageUrl(url);
			const post = method === "POST";
			const expected = remote + (post ? "/git-upload-pack" : "/info/refs?service=git-upload-pack");
			if (!target || target.protocol !== "https:" || url !== expected || post !== !!body) unsupported();
			const upload = body ? await readBytes(body) : undefined;
			const response = await openPublic(target, signal, upload);
			try {
				const type = response.headers["content-type"]?.split(";")[0].trim().toLowerCase();
				const format = post ? "result" : "advertisement";
				if (response.statusCode !== 200 || type !== `application/x-git-upload-pack-${format}`) {
					throw invalid("args", "web: repository requires public Git smart HTTPS without redirects");
				}
				const bytes = await readBytes(response, post ? MAX_PACK_MIB : 2);
				return {
					url, method, statusCode: 200, statusMessage: "OK", headers: { "content-type": type },
					body: (async function* () { yield bytes; })(),
				};
			} finally {
				response.destroy();
			}
		},
	};
}

export async function readRepository(url: URL, signal: AbortSignal) {
	const { remote, name, ref, path } = repository(url);
	const repo = { fs: createFsFromVolume(new Volume()), gitdir: "/repo" };
	try {
		await init({ ...repo, bare: true });
		const { fetchHead } = await fetchGit({
			...repo, url: remote, ref, http: transport(remote, signal), depth: 1, singleBranch: true, tags: false,
		});
		if (!fetchHead) throw invalid("args", "web: repository has no commits");
		const fileText = async (entry: TreeEntry) => {
			if (!/^100(644|755)$/.test(entry.mode)) throw invalid("args", "web: expected a regular file");
			const { blob } = await readBlob({ ...repo, oid: entry.oid });
			if (blob.includes(0)) throw invalid("args", "web: repository file is binary");
			return new TextDecoder().decode(blob);
		};
		const title = [name, ...path].join("/");
		let oid = fetchHead;
		for (let depth = 0; ; depth++) {
			signal.throwIfAborted();
			const { tree } = await readTree({ ...repo, oid });
			if (depth === path.length) {
				const entries = tree.slice(0, MAX_ENTRIES).map((item) => item.path + (item.type === "tree" ? "/" : ""));
				const readme = tree.find((item) => /^readme(?:\.md|\.txt|\.rst|\.markdown)?$/i.test(item.path)
					&& item.mode === "100644");
				const heading = `${title} @ ${fetchHead}\n\n${entries.join("\n")}`;
				const content = readme ? `${heading}\n\n${readme.path}\n\n${await fileText(readme)}` : heading;
				return { kind: "document" as const, title, content, truncated: tree.length > MAX_ENTRIES };
			}
			const entry = tree.find((item) => item.path === path[depth]);
			if (!entry) throw invalid("args", "web: repository path not found");
			if (entry.type === "tree") oid = entry.oid;
			else if (depth + 1 === path.length && entry.type === "blob") {
				return { kind: "document" as const, title, content: await fileText(entry), truncated: false };
			} else throw invalid("args", "web: cannot traverse repository links or submodules");
		}
	} catch (error) {
		signal.throwIfAborted();
		if (isChordError(error)) throw error;
		throw invalid("args", "web: unable to read public repository or revision");
	}
}
