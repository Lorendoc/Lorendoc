# Lorendoc

<img src="src/web/branding/lorendoc-logo.svg" alt="" width="56" height="56" />

Lorendoc is a self-hosted editor for writing and publishing documentation. Use
it to organize product guides, project handbooks and reference pages. Write in
Visual mode or edit Markdown alongside the rendered page in Preview. Build a
standalone site when it is ready to share.

See the [Extended Markdown guide](EXTENDED_MARKDOWN.md) for callouts, code
metadata, tabs, cards, accordions and local Mermaid diagrams.

## Features

- Preview Markdown while editing and browse the saved documentation with
  navigation and search by page title or heading.
- Customize branding, colors, layout, footer and metadata per project.
- Build static documentation for independent hosting. Export websites as folders
  or ZIP archives and export or import project sources separately.
- Automate project, page, navigation and asset work through REST or MCP.

![Lorendoc with Markdown source and a live preview side by side](documentation-data/media/editor.png)

Browse the [live documentation](https://lorendoc.github.io/Lorendoc/) to see the
published result, including page navigation, search and Markdown examples.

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
To run the published application on a Linux server, save
[`compose.yaml`](compose.yaml) in the installation directory and prepare its
data folder. The container runs as UID and GID `1000`.

```bash
sudo install -d -m 0750 -o 1000 -g 1000 ./data
docker compose pull
docker compose up -d
```

Compose mounts `./data` at `/data`, so projects survive container recreation.
The editor listens on `127.0.0.1:3000` on the host. Compose sets an 8 MiB limit
per uploaded image. Set `MAX_ASSET_BYTES` in bytes to override it, or
`LORENDOC_IMAGE` to select another published version or `latest`.

If upgrading a stack that used the `lorendoc-data` named volume, copy the
volume's contents into `./data` before starting with this file.

### Container releases and upgrades

The publishing workflow builds and publishes the two images when a version tag
points to a commit on `main`. Git tags keep the `v` prefix; GHCR tags drop it,
so `v0.1.1` publishes `0.1.1` and `v0.1.0-rc.1` publishes `0.1.0-rc.1`. Stable
releases also update `latest`. Prereleases leave `latest` unchanged.

Keep application data in a persistent volume. Stop writes and back up the volume
before upgrading. Keep the prior image and restore the backup into a separate
volume if a rollback is needed. Verify the restored project before switching
traffic back.

The [GitHub Pages workflow](.github/workflows/pages.yml) builds and deploys the
guide in `documentation-data/` when a release tag is pushed for a commit on
`main`. CI verifies the site under the repository path.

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

## API and MCP

Keep the administrative editor and its API behind access control on a shared
host. See the [integration guide](API_MCP.md) for REST authentication, project
grants, revision checks, OpenAPI and MCP client setup.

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
