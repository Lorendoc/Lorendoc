# Lorendoc

Lorendoc is an open-source, self-hosted documentation management platform built
around Markdown content. Phase 1 provides a working multi-project editor.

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

Fastify listens on `http://127.0.0.1:3000` and Vite on `http://127.0.0.1:5173`.
Vite proxies `/api` to Fastify. Configuration is documented in `.env.example`;
environment files are not loaded by the backend automatically — export variables
in the shell or process manager.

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
- Relative Markdown links in preview
- Development `pino-pretty` logs and production JSON logs

## Known limitations

- No authentication; suitable only for trusted local or controlled environments
- No Git history, Builder, Viewer, or WYSIWYG editor yet
- Preview is a temporary sanitized renderer, not the future Markdown Engine

## Commands

- `npm run dev` — backend and Vite development server
- `npm run build` — production application build
- `npm start` — run `dist/server.js`
- `npm run lint` / `npm run typecheck` / `npm test`
- `npm run format` / `npm run format:check`
- `npm run migrate:storage` — one-shot experimental layout convert

## License

Lorendoc is licensed under the [MIT License](LICENSE).
