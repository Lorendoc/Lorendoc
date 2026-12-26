# Lorendoc

Lorendoc is an open-source, self-hosted documentation management platform built
around Markdown content. Authors can edit in Visual or Source mode on one
CodeMirror 6 buffer; Markdown remains the only on-disk document format.

See the [Extended Markdown guide](EXTENDED_MARKDOWN.md) for callouts, code
metadata, tabs, cards, accordions and local Mermaid diagrams.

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
`/api/v1` and `/preview-build` to Fastify on `http://127.0.0.1:3000`. Browser
visits to `:3000` redirect to Vite; API routes stay on `:3000`.

Documentation Viewer URLs:

```text
http://127.0.0.1:5173/view/<project-slug>
http://127.0.0.1:5173/view/<project-slug>/<page-slug-path>
```

Static build preview URLs:

```text
http://127.0.0.1:5173/preview-build/<project-slug>/
```

`npm run dev:server` starts only the API after building viewer static assets.
Use `npm run dev` for the full UI.

Configuration is documented in `.env.example`; environment files are not loaded
by the backend automatically — export variables in the shell or process manager.

## Production build and startup

```bash
npm run build
npm start
```

One Fastify process serves the web application and REST API from
`http://127.0.0.1:3000` by default.

## Deployment

Start the application with Docker Compose using `docker compose up -d --build`.
The editor is available at `http://127.0.0.1:3000`. Set `LORENDOC_PORT` to
change the host port. Compose stores projects and exports in the named
`lorendoc-data` volume. Preserve that volume when updating the application. Back
up the volume with the application stopped. To restore, stop the application,
restore the backup into a fresh volume, then restart and verify the project list
before switching traffic.

For folder exports outside the data volume, mount a writable directory at
`/exports` and set `EXPORT_DIR=/exports` in the Compose service. Bind-mounted
directories must be writable by the runtime user. The default Compose port binds
to loopback. Keep the editor behind an access-controlled endpoint when deploying
it on a shared host.

Build a static site from a project already stored in the flat project layout.
The output directory must be new, outside the data directory and under an
existing parent. Use a copy of the input data when another process is building
or editing the same project.

```bash
npm run build
node dist/service/build-site.js --data-dir data --project docs --output website
docker build -t lorendoc-static deploy/nginx
docker run --rm -p 127.0.0.1:8080:8080 \
  -v "$PWD/website:/usr/share/nginx/html:ro" lorendoc-static
```

For a self-contained Nginx image, use the static image as the base and
`COPY website/ /usr/share/nginx/html/` in a derived Dockerfile. Release tags
publish the application and its `-static` companion to GHCR for AMD64 and ARM64.
To use a published version with Compose, set `LORENDOC_IMAGE` to the versioned
application image, run `docker compose pull`, then
`docker compose up -d --no-build`.

GitHub Pages deployment is deferred. The commented draft lives in
[`.github/workflows/pages.yml.disabled`](.github/workflows/pages.yml.disabled).

## Configuration

Common environment variables:

- `HOST`, `PORT`
- `NODE_ENV` (`development` | `test` | `production`)
- `LOG_LEVEL`
- `DATA_DIR` — runtime data root (default `./data`)
- `EXPORT_DIR` — website folder export root (default `DATA_DIR/exports`)
- `MAX_ASSET_BYTES`
- `MAX_IMPORT_BYTES`, `MAX_IMPORT_UNCOMPRESSED_BYTES`, `MAX_IMPORT_FILES`,
  `MAX_IMPORT_FILE_BYTES`, `IMPORT_TTL_MS`

## Data storage

Each project lives under `DATA_DIR/projects/{projectSlug}/`:

```text
lorendoc.json
navigation.json
content/*.md
assets/images/
```

Compiled static sites are written to `DATA_DIR/builds/{projectSlug}/` using
Clean URLs (`.../page/index.html`). Build reports are stored outside the public
site tree under `DATA_DIR/build-reports/`. Website folder exports go to
`EXPORT_DIR/{projectSlug}/` (default `DATA_DIR/exports/`).

Projects are identified by unique slug. Page nesting is stored in
`navigation.json`; Markdown files remain flat and readable.

Experimental layouts can be converted with:

```bash
npm run migrate:storage
npm run migrate:storage -- --restore <backup>
```

## License

Lorendoc is licensed under the [MIT License](LICENSE).
