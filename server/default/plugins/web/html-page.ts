import { HTMLElement, type Node, parse, TextNode } from "node-html-parser";
import { publicPageUrl } from "./fetch-policy.ts";
import { clipText } from "./text.ts";

const BLOCKS = new Set(["article", "aside", "blockquote", "br", "dd", "div", "dt", "li", "p", "section", "tr"]);

export function htmlPage(html: string, url: URL, limit: number) {
	// Parse markup inside <pre> so syntax highlighting spans don't become code.
	const doc = parse(html, { blockTextElements: { script: true, noscript: true, style: true } });
	const title = doc.querySelector("title")?.text ?? "";
	const href = doc.querySelector("base[href]")?.getAttribute("href");
	const base = href ? publicPageUrl(href, url) : url;
	const hidden = 'head,title,script,style,noscript,template,svg,nav,footer,[hidden],[aria-hidden="true"]';
	for (const node of doc.querySelectorAll(hidden)) node.remove();
	const article = doc.querySelector("main,article,[role=main]") ?? doc.querySelector("body") ?? doc;

	let content = "";
	let separator = "";
	let truncated = false;

	// Bound expansion from relative links, keeping URLs and code fences intact at the cutoff.
	function append(text: string, open = "", close = "") {
		if (!text || truncated) return;
		const gap = content ? separator : "";
		const space = limit - content.length - gap.length - open.length - close.length;
		if (text.length > space) truncated = true;
		if (space <= 0) return;
		content += gap + open + clipText(text, space) + close;
		separator = "";
	}

	function visit(node: Node) {
		if (truncated) return;
		if (node instanceof TextNode) {
			const text = node.text.replace(/\s+/g, " ");
			if (text.startsWith(" ") && !separator) separator = " ";
			append(text.trim());
			if (text.endsWith(" ") && !separator) separator = " ";
			return;
		}
		if (!(node instanceof HTMLElement)) return;
		const tag = node.localName;
		if (tag === "pre") {
			separator = "\n";
			const { text, fence, hint } = codeBlock(node);
			append(text, fence + hint + "\n", "\n" + fence);
			separator = "\n";
			return;
		}
		if (tag === "a") {
			const href = node.getAttribute("href")?.trim();
			const target = href && publicPageUrl(href, base);
			if (target) {
				const label = node.text.trim() || node.querySelector("img")?.getAttribute("alt")?.trim();
				if (!label || (href.startsWith("#") && /^[¶#]$/.test(label))) return;
				const link = target.href.replaceAll("(", "%28").replaceAll(")", "%29");
				append(label.replace(/\s+/g, " ").replace(/[\\[\]]/g, "\\$&"), "[", `](${link})`);
				return;
			}
		}
		const heading = /^h[1-6]$/.test(tag);
		const block = heading || BLOCKS.has(tag);
		if (block) separator = "\n";
		if (heading || tag === "li") {
			append(heading ? "#".repeat(Number(tag[1])) : "-");
			separator = " ";
		}
		for (const child of node.childNodes) visit(child);
		if (block) separator = "\n";
		else if (tag === "td" || tag === "th") separator = " ";
	}

	for (const node of article.childNodes) visit(node);
	return { title, content, truncated };
}

function codeBlock(pre: HTMLElement) {
	const code = pre.querySelector("code") ?? pre;
	const language = code.getAttribute("data-lang") ?? /(?:^|\s)language-(\S+)/.exec(code.classNames)?.[1];
	const text = pre.text.replace(/\r\n?/g, "\n").replace(/^\n|\n$/g, "");
	let length = 3;
	for (const run of text.matchAll(/`+/g)) length = Math.max(length, run[0].length + 1);
	const fence = "`".repeat(length);
	const hint = language && /^[\w+#.-]{1,32}$/.test(language) ? language : "";
	return { text, fence, hint };
}
