import { WEB_TITLE } from "./contract.ts";
import { webPlugin } from "./plugin.ts";

export const messages = webPlugin.messages({
	en: {
		title: WEB_TITLE,
		note: "Agents can search the web and read public pages.",
		hidden: "Disabled here: agents here and below get no web tools.",
		search: "Search the web",
		fetch: "Read web pages",
		providers: "Providers · All workspaces",
		searchProvider: "Search provider",
		fetchProvider: "Page reader",
		local: "Local",
		disclosure: "External providers receive search terms or page URLs and may charge for requests.",
		missingKey: (name: string, key: string) => `${name}: set ${key} on the server.`,
		unavailable: (name: string) => `${name} is unavailable.`,
	},
	"zh-Hans": {
		title: "网络工具",
		note: "Agent 可以搜索互联网并读取公开网页。",
		hidden: "已在此处停用：此处及下级位置的 Agent 无法使用网络工具。",
		search: "联网搜索",
		fetch: "读取网页",
		providers: "服务提供商 · 所有工作区",
		searchProvider: "搜索服务",
		fetchProvider: "网页读取",
		local: "本地",
		disclosure: "外部服务商会收到搜索词或网页地址，可能产生费用。",
		missingKey: (name: string, key: string) => `${name}：请在服务器上设置 ${key}。`,
		unavailable: (name: string) => `${name} 不可用。`,
	},
});
