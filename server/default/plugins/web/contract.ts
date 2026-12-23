import { lit, obj, type Static, str, union } from "@earendil-works/pi-roam/v1";
import { toolSwitches } from "@earendil-works/pi-roam/v1/harness";
import { webPlugin } from "./plugin.ts";

export const SearchHit = obj({ title: str(), url: str(), snippet: str() });
export type SearchHit = Static<typeof SearchHit>;

export const ProviderAvailability = union([
	lit("ready"),
	lit("unavailable"),
	obj({ missingKey: str({ pattern: "^[A-Za-z_][A-Za-z0-9_]*$" }) }),
]);
export type ProviderAvailability = Static<typeof ProviderAvailability>;

export const WEB_TOOLS = ["search", "fetch"] as const;
export type WebTool = (typeof WEB_TOOLS)[number];
export const WEB_TITLE = "Web tools";
export const WebTools = webPlugin.thing("tools", toolSwitches(WEB_TOOLS, WEB_TITLE));
