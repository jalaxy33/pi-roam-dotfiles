import { invalid } from "@earendil-works/pi-roam/v1";

export async function readBytes(body: AsyncIterable<Uint8Array>, maxMiB = 2) {
	const chunks: Uint8Array[] = [];
	let size = 0;
	for await (const chunk of body) {
		size += chunk.byteLength;
		if (size > maxMiB * 1024 * 1024) throw invalid("args", `web: response exceeds ${maxMiB} MiB`);
		chunks.push(chunk);
	}
	return Buffer.concat(chunks);
}

export async function readText(body: AsyncIterable<Uint8Array>, charset = "utf-8") {
	return new TextDecoder(charset).decode(await readBytes(body));
}

export function record(value: unknown): value is Record<string, unknown> {
	return value !== null && typeof value === "object" && !Array.isArray(value);
}

export function requiredKey(name: string, keyName: string) {
	const key = process.env[keyName]?.trim();
	if (!key) throw invalid("args", `web: set ${keyName} on the Pi Roam server to use ${name}`);
	return key;
}

export function postJson(name: string, keyName: string, endpoint: string, body: object, signal: AbortSignal) {
	return requestJson(name, endpoint, signal, {
		headers: { Authorization: `Bearer ${requiredKey(name, keyName)}` },
		body,
	});
}

// Only for fixed provider endpoints. Operator-configured hosts go through openPublic.
export async function requestJson(
	name: string,
	endpoint: string,
	signal: AbortSignal,
	{ headers, body }: { headers?: Record<string, string>; body?: object },
) {
	signal.throwIfAborted();
	const response = await fetch(endpoint, {
		method: body === undefined ? "GET" : "POST",
		redirect: "error",
		headers: { Accept: "application/json", ...(body && { "Content-Type": "application/json" }), ...headers },
		body: JSON.stringify(body),
		signal,
	});
	if (!response.ok || !response.body) {
		await response.body?.cancel();
		throw invalid("args", `web: ${name} returned HTTP ${response.status}`);
	}
	return readJson(name, response.body);
}

export async function readJson(name: string, body: AsyncIterable<Uint8Array>) {
	const text = await readText(body);
	try {
		const result: unknown = JSON.parse(text);
		if (record(result)) return result;
	} catch {
		// JSON parser errors can contain private response excerpts.
	}
	throw invalid("args", `web: invalid ${name} response`);
}
