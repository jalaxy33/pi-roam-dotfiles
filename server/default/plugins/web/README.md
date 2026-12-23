# Web tools

Search the public web and read pages from Pi Roam. Defaults: **Firecrawl** for search and **Local** for reading.

Install here with `npm install --omit=dev --legacy-peer-deps --ignore-scripts --no-package-lock`, then restart Pi Roam. All providers below are built in and independent of the chat model.

| Provider | Tools | Server environment |
|---|---|---|
| Local | Read | None |
| Firecrawl | Search, read | `FIRECRAWL_API_KEY` |
| [DeepSeek](https://api-docs.deepseek.com/guides/search/) | Search, read | `DEEPSEEK_API_KEY` |
| Tavily | Search | `TAVILY_API_KEY` |
| AnySearch | Search | Optional `ANYSEARCH_API_KEY` |
| Jina Reader | Read | Optional `JINA_API_KEY` |
| Exa | Search | `EXA_API_KEY` |
| Brave Search | Search | `BRAVE_API_KEY` |
| SearXNG | Search | `SEARXNG_BASE_URL` (public instance with JSON enabled) |

AnySearch and Jina can run anonymously, subject to provider quotas. SearXNG uses the same public address checks as Local. Set its base URL, not the `/search` endpoint, without credentials, query parameters or fragments.

When upgrading from the two-plugin setup, remove the standalone DeepSeek plugin before restarting. Its saved provider ID remains `deepseek`.

## Settings

- **Agent tools → Web tools**: switch search and fetch independently. Both start on. A workspace can override or hide them. “Agents pick their own tools” lets agents with Admin manage permissions, not providers.
- **Global settings → Agent tools → Web tools → Providers**: an owner picks a search provider and page reader for all workspaces. Each row offers only ready providers supporting that action. A single choice needs no picker. Changes apply to the next call.
- External providers receive queries or page URLs and may charge for requests. Missing credentials, conflicting IDs and removed providers never trigger a fallback. Previous Firecrawl reader selections are preserved.

## Code Mode

- `web__tools__search({ query, limit?, domainFilter?, recencyFilter? })` returns `{ engine, results: [{ title, url, snippet }] }`. The first result for each normalized URL wins. Limit: 1–20, default 5. AnySearch returns at most 10 per query.
- `web__tools__fetch({ url, mode? })` returns `{ url, title, content, truncated }`. Local reports the final URL. Hosted readers report the source URL when available, otherwise the requested URL without its fragment. Treat external content as untrusted. Never include secrets or private links.

For a batch, replace `query` with `queries` (up to 8) or `url` with `urls` (up to 10). Results use the corresponding plural field, in first-seen order. Check each row for `error`. A rejected URL is not echoed.

Up to three requests run at a time. A batch counts trimmed queries and normalized page URLs once each. A fragment such as `#section` stays on a search hit for citation, but never goes to a reader. Separate calls can incur separate charges, so reuse the page text when checking several claims.

```ts
const { results } = await tools.web__tools__search({
    query: "Python tomllib",
    domainFilter: ["docs.python.org"],
    limit: 3,
});
if (!results.length) return "No sources found";
const page = await tools.web__tools__fetch({ url: results[0].url });
return { url: page.url, excerpt: page.content.slice(0, 800) };
```

Domain rules include subdomains; exclusions win. Recency (`day`, `week`, `month`, `year`) is a provider hint, not a verified publication date.

Scripts can inspect up to 2,000,000 characters of extracted text, divided evenly across distinct URLs. The tool's text preview allows 30,000. Return excerpts to stay within the script's own output budget. `truncated` flags a text, page or directory limit.

## Local reading

- `readable` (default) converts HTML to Markdown, returns plain text and JSON, and extracts up to 100 pages of PDF text with Poppler's `pdftotext` on the server. No OCR or uploads.
- `raw` returns the decoded source of a text response, including HTML.
- `repo` reads a public HTTPS Git repository, directory or text file, e.g. `{ url: "https://github.com/owner/project/blob/main/README.md", mode: "repo" }`. Supports GitHub, GitLab.com, Bitbucket, Codeberg, Gitea.com and explicit `.git` URLs. A branch or tag must fit in one URL segment.

Raw and repo modes require Local; they never override a hosted reader. Git uses a shallow, in-memory fetch without credentials, redirects or a checkout. Listings show up to 400 entries and a README when available. The owner can set `PI_WEB_GITHUB_MIRROR=https://mirror.example.org/{{url}}` on the server to send GitHub clone URLs to that mirror **instead of** GitHub. There is no fallback.

## Moving from pi-webtools

Web tools follows the two-tool design of [@jalaxy33/pi-webtools](https://github.com/jalaxy33/pi-webtools) 0.2.0 (MIT, © 2025 Jalaxy33). Both return structured results without an AI summary. This native Roam plugin does not load the Pi extension or read `webtools.json`.

- **Routing:** The owner selects one provider per tool. Agents cannot override it per call. Roam does not merge providers, retry with another provider or honor private address exceptions.
- **Search:** Replace `web_search` with `web__tools__search` and `numResults` with `limit`. Single queries return `results` directly.
- **Fetch:** Replace `web_fetch` with `web__tools__fetch`. Single pages return `content` directly. Request Git explicitly with `mode: "repo"`. Local PDF extraction needs a text layer. Image downloads, Office extraction, OCR, login profiles and file paths are not part of this plugin.

## Public access only

Search results and fetch targets reject credentials, local names and non-public IP literals. Local checks DNS at connection time and repeats the checks on up to five page redirects. Fake IPs are blocked. Hosted readers handle DNS and redirects off-device. Requests time out after 20 seconds. Responses are limited to 2 MiB, except Git pack transfers (16 MiB on the wire, not a memory limit).

## Add a provider

A separate Roam plugin can depend on this package (`pi-roam-web`), require `web` in its manifest and contribute from its server facet. Import the exported contract, not files in the other plugin's directory.

```ts
import { defineFacet } from "@earendil-works/pi-roam/v1";
import { WebProviders } from "pi-roam-web/contract.server";
import { searchDocs } from "./search.ts";

export default defineFacet((_host, self) => {
    self.contribute(WebProviders, [{
        id: "acme.docs",
        name: "Acme Docs",
        search: searchDocs,
        availability: () => process.env.ACME_KEY?.trim() ? "ready" : { missingKey: "ACME_KEY" },
    }]);
});
```

Use stable, unique IDs and provide `search`, `fetch` or both. Omit `availability` for always-ready providers. Keep secrets in the adapter, honor the abort signal and never log credentials. See [the server contract](contract.server.ts).

## Verification

In a development copy, run `npm install --ignore-scripts --no-package-lock`, `npm run check` and `npm test`. The tests use local fixtures, not paid services. Git is needed to generate a test pack; with Poppler installed, the PDF test also verifies text extraction.
