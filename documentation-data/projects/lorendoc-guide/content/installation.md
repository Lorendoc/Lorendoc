# Installation

## System requirements

Use Node.js 24 LTS for a source installation. The published application image
runs on Linux AMD64 and ARM64.

## Run with Docker Compose

On a Linux host with Docker and the Compose plugin, save this file as
`compose.yaml` in the directory where you want to keep Lorendoc.

```yaml
services:
  lorendoc:
    image: "${LORENDOC_IMAGE:-ghcr.io/lorendoc/lorendoc:0.1.1}"
    ports:
      - "${LORENDOC_BIND_ADDRESS:-127.0.0.1}:${LORENDOC_PORT:-3000}:3000"
    environment:
      LORENDOC_INTEGRATION_GRANTS:
      LOG_LEVEL: "${LOG_LEVEL:-info}"
      MAX_ASSET_BYTES: "${MAX_ASSET_BYTES:-8388608}"
      MAX_IMPORT_BYTES: "${MAX_IMPORT_BYTES:-104857600}"
      MAX_IMPORT_UNCOMPRESSED_BYTES: "${MAX_IMPORT_UNCOMPRESSED_BYTES:-524288000}"
      MAX_IMPORT_FILES: "${MAX_IMPORT_FILES:-10000}"
      MAX_IMPORT_FILE_BYTES: "${MAX_IMPORT_FILE_BYTES:-33554432}"
      IMPORT_TTL_MS: "${IMPORT_TTL_MS:-900000}"
    volumes:
      - ./data:/data
    restart: unless-stopped
```

From the same directory, prepare the bind mount for the container's user and
start the service.

```bash
sudo install -d -m 0750 -o 1000 -g 1000 ./data
docker compose config --quiet
docker compose pull
docker compose up -d
curl -fsS http://127.0.0.1:3000/api/v1/health
```

The host directory `./data` holds the projects and build files. If you are
switching from an older Compose file that used the `lorendoc-data` named volume,
stop writes and copy its contents into `./data` before starting this stack. Back
up the directory before upgrading the image.

Open [localhost on port 3000](http://127.0.0.1:3000/) from the server. For
remote access, use an SSH tunnel or an authenticated reverse proxy. The default
image upload limit is 8 MiB per file. `MAX_ASSET_BYTES` is in bytes. The ZIP
import settings control a separate limit.

To enable automation, set `LORENDOC_INTEGRATION_GRANTS` as described in
[API and MCP](./api-and-mcp.md).

## Run from source

```bash
npm ci
npm run build
npm start
```

Open the editor at [localhost on port 3000](http://127.0.0.1:3000/).

![Sample image](../assets/images/sample.png)

Return to [Getting Started](./getting-started.md) for a diagram of the
publication workflow.
