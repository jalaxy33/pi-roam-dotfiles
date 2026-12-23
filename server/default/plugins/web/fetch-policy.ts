import { isIP } from "node:net";
import ipaddr from "ipaddr.js";

// Reject local names before the system can expand a search suffix. This is also
// used for links in the output; only the reader resolves names, at connection time.
export function publicPageUrl(value: string, base?: URL) {
	const url = URL.parse(value, base);
	if (!url || url.username || url.password || !["http:", "https:"].includes(url.protocol)) return;
	if (url.href.length > 4096) return;
	const host = url.hostname.replace(/^\[|\]$|\.+$/g, "");
	const family = isIP(host);
	if (family) {
		if (ipaddr.parse(host).range() !== "unicast") return;
		if (family === 6 && !/^[23]/.test(host)) return; // IPv6 global unicast: 2000::/3
	} else if (!host.includes(".") || /(?:^|\.)(localhost|local|lan|internal|home\.arpa)$/.test(host)) {
		return;
	}
	return url;
}

// A fragment identifies a section for citation, not a different HTTP request.
// Never send it to a reader or count it against the batch budget.
export function requestUrl(value: string, base?: URL) {
	const url = publicPageUrl(value, base);
	if (url) url.hash = "";
	return url;
}
