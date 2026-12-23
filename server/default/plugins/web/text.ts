// JavaScript length counts UTF-16 units. Keep a complete last character at a cutoff.
export function clipText(text: string, limit: number) {
	if (text.length <= limit) return text;
	const last = text.charCodeAt(limit - 1);
	return text.slice(0, last >= 0xd800 && last <= 0xdbff ? limit - 1 : limit);
}

export function titleOrUrl(title: string, url: string) {
	return clipText(title.trim() || url, 500);
}
