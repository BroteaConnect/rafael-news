# rafael-news docs

Documentation for Brotea News, the server-rendered Astro portal.

- [architecture.md](./architecture.md) — the portal itself: route map in both
  languages (including `/rss.xml`, `/sitemap.xml`, the `/boletin/*` pages and the
  newsroom's `/admin/noticias` routes), the content layer
  (`src/lib/content/`: Postgres schema, in-memory snapshot, `LISTEN`-driven
  refresh, ETag), the accessor contract, the newsroom write path
  (`src/lib/newsroom/store.ts`, the story-level permission check, slug at
  publish time, the single lead, `src/lib/markdown.ts`: escape-first
  rendering into `body_html`, the allowed subset and the link-scheme filter, and
  `src/lib/youtube.ts`: the link parser behind a story's optional YouTube video,
  how the editor saves the field, the click-to-load facade that renders it,
  and the feature's known limits: no CSP yet, story page only, and a
  third-party seeded video), the
  newsletter's double opt-in (`POST /api/newsletter`, `newsletter_subscribers`,
  token lifecycle, rate limits), the two newsroom screens (day-grouped list with
  stretched-link rows, two-column editor with its `form=` publish controls), copy
  vs editorial content, the section components, the theme and formatting rules,
  day grouping in the outlet's timezone (`src/lib/dates.ts`), where tests
  must live, and the desk at `/mesa` (`src/lib/desk/`): what on it is real and
  what is a flagged sample, the agitation index, why nothing on it may depend
  on the server's clock, the 0–100 geometry shared by server and browser, the
  library-free WebGL pulse and what the page is without JavaScript.
- [plan-mesa.md](./plan-mesa.md) *(in Spanish)* — where the desk came from and
  where it goes: what was taken from the Cantor console and what was left out,
  what the reference site (CASO Morning Brief) does and where this portal
  already beats it, and the phases still to build (sources and key terms per
  story, a real market data provider, the macro radar).
- [mcp.md](./mcp.md) — the MCP server at `POST /api/mcp`: the transport
  decisions (JSON only, no SSE, stateless, no batching, the two protocol
  versions), the bearer-key model with its scopes, expiry and revocation — and
  why OAuth is deferred —, every error code with its HTTP status and the two
  `401`s, the eight tools with their inputs and outputs, how to mint a key at
  `/admin/mcp`, the Claude Code and desktop client snippets, a `curl` transcript
  of a whole session, what no tool can do (publish, edit a published story,
  touch subscribers or users), why no tool carries a story's YouTube video,
  and the degraded modes.
- [redaccion.md](./redaccion.md) *(in Spanish)* — the newsroom as its people use
  it: invitation-only access, signing in with Google (which never creates an
  account), what each role can do, the day-grouped story list,
  writing and previewing a story in Markdown one language at a time in the
  two-column editor, attaching a YouTube video to it, publishing, marking the lead and pulling a story off the
  site, creating and revoking a Claude key (and why no key can publish), plus
  the first-owner bootstrap and what the session, CSRF and password design
  protect.
- [deployment.md](./deployment.md) — how it ships: the three-stage Dockerfile
  (node runtime, no nginx) and its `api/newsletter` build gate, the
  `DATABASE_URL`, SMTP and `GOOGLE_*` runtime variables (with the one-off
  Google Cloud Console setup), the migrations applied at boot
  (`001_content`, `002_newsletter`, `003_auth`, `004_story_video`,
  `005_mcp_tokens`, `006_google_identity`), the `runtime`
  service contract in `brotea.json` that CI and Coolify both read, the Coolify
  configuration (dockerfile build pack, port 4321, `is_static=false`), the URL
  and caching scheme, and the release process with its two required workflows.
- [gate-web.md](./gate-web.md) *(in Spanish)* — `npm run gate:web`, the speed and
  accessibility gate that fails a PR from its own workflow
  (`.github/workflows/calidad-web.yml`): it boots the built server without
  `DATABASE_URL` and asks it over HTTP for the gzipped HTML/JS/CSS weight of five
  pages against fixed budgets, `s-maxage` + `ETag` on public pages, `no-store` +
  `noindex` on `/admin`, no `ETag` on `/healthz`, one `h1` with no heading-level
  skips, `alt` on images, a label on every control, and that the home page
  references nothing from `/admin` — plus what it deliberately does not measure
  (LCP, CLS, anything needing a real browser).
