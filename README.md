# Lorendoc

Lorendoc is an open-source, self-hosted documentation management platform built
around Markdown content.

- Phase 1 provides a working multi-project editor.
- Phase 2 adds a shared server Markdown Engine for Live Preview.
- Phase 3 adds a Documentation Viewer for reading saved project docs.

## Requirements

- Node.js 24 LTS (the exact development version is in `.node-version`)

## Installation

```bash
npm install
```

## Development startup

```bash
npm run dev
```

Open the editor at `http://127.0.0.1:5173`. Vite serves the UI there and proxies
`/api/v1` to Fastify on `http://127.0.0.1:3000`. Browser visits to `:3000`
redirect to Vite; API routes stay on `:3000`.

Documentation Viewer URLs:

```text
http://127.0.0.1:5173/view/<project-slug>
http://127.0.0.1:5173/view/<project-slug>/<page-slug-path>
```

`npm run dev:server` starts only the API. Use `npm run dev` for the full UI.

Configuration is documented in `.env.example`; environment files are not loaded
by the backend automatically — export variables in the shell or process manager.

## Production build and startup

```bash
npm run build
npm start
```

One Fastify process serves the web application and REST API from
`http://127.0.0.1:3000` by default.

## Configuration

Common environment variables:

- `HOST`, `PORT`
- `NODE_ENV` (`development` | `test` | `production`)
- `LOG_LEVEL`
- `DATA_DIR` — runtime data root (default `./data`)
- `MAX_ASSET_BYTES`

## Data storage

Each project lives under `DATA_DIR/projects/{projectSlug}/`:

```text
lorendoc.json
navigation.json
content/*.md
assets/images/
```

Projects are identified by unique slug. Page nesting is stored in
`navigation.json`; Markdown files remain flat and readable.

Experimental layouts can be converted with:

```bash
npm run migrate:storage
npm run migrate:storage -- --restore <backup>
```

Do not run conversion against real user data without an explicit backup review.

## Current features

- Multiple documentation projects
- Recursive navigation tree without groups
- CodeMirror Markdown editing with Edit / Split / Preview
- Explicit save with revision conflict detection
- Image upload and asset panel
- Shared server Markdown Engine for Live Preview
- Relative Markdown link and asset resolution
- Server-side syntax highlighting with light/dark compatible HTML
- Documentation Viewer with navigation, outline, scrollspy, breadcrumbs,
  previous/next, search, and light/dark/system themes
- View documentation action from the editor (saved content)
- Development `pino-pretty` logs and production JSON logs

## Known limitations

- No authentication; suitable only for trusted local or controlled environments
- No Git history, Static Builder, publishing, or WYSIWYG editor yet
- Viewer Website Preview shows saved files only; unsaved editor drafts are not
  live-synced into an open Viewer tab
- Viewer URLs are preview routes, not the final published site URL scheme

## Commands

- `npm run dev` — backend and Vite development server
- `npm run build` — production application build
- `npm start` — run `dist/server.js`
- `npm run lint` / `npm run typecheck` / `npm test`
- `npm run format` / `npm run format:check`
- `npm run migrate:storage` — one-shot experimental layout convert

## Specs

Technical notes live in `notes/`, starting with `notes/VIEWER.md`.

## License

Lorendoc is licensed under the [MIT License](LICENSE).
