# Lorendoc API and MCP

Use the integration API to work with saved Lorendoc projects from scripts and
MCP clients. The API and editor use the same services and project files.

## Enable access

Generate a token with Node.js. Keep the output in a secret store.

```bash
node -e "console.log(require('node:crypto').randomBytes(32).toString('base64url'))"
```

Set `LORENDOC_INTEGRATION_GRANTS` on the Lorendoc server and restart it. For
example, give one client read access to the project with slug `guide`.

```bash
export LORENDOC_INTEGRATION_GRANTS='[{"token":"REPLACE_WITH_A_GENERATED_TOKEN","projects":["guide"],"access":"read"}]'
npm start
```

Replace the example token before starting. Tokens must contain 43–128 base64url
characters. Each grant accepts an array of project slugs or `"*"`. Use `read`
for browsing sources, searching, checking build status and validating Markdown.
The `read` grant can also download the built website. Use `write` for editing,
managing assets and building. Creating projects requires a write grant with
`"*"`. Rotate or revoke a token by changing the grant configuration and
restarting the server. Review grants before reusing a deleted project's slug
because grants follow slugs.

The supplied Compose file forwards `LORENDOC_INTEGRATION_GRANTS` from the shell
when you start or recreate the service.

Keep the application listener on a trusted network. For remote integrations, use
HTTPS and configure the reverse proxy to expose only `/api/v1/integration/` on
the integration hostname. Keep the editor, its existing API routes and static
build previews behind separate access control.

## Call REST

Set `LORENDOC_API_TOKEN` to an authorized token on the client.

```bash
curl -H "Authorization: Bearer $LORENDOC_API_TOKEN" \
  http://127.0.0.1:3000/api/v1/integration/projects

curl -H "Authorization: Bearer $LORENDOC_API_TOKEN" \
  http://127.0.0.1:3000/api/v1/integration/openapi.json
```

The OpenAPI document describes operations, permissions and inputs. Requests and
responses use JSON. For assets, send or receive `contentBase64`. Search matches
titles, slugs, breadcrumbs and headings and returns up to 50 pages. Page
validation accepts saved Markdown or an optional draft in the same page context.
A build writes the saved project to Lorendoc's static build storage. Inspect the
build result's `status`, including when the HTTP response is 200.

Read a page to obtain its content revision. Send that value as `baseRevision`
when replacing Markdown. Read navigation for the revision used to create or move
a page or update its metadata. Leaf deletion requires both the content revision
and `navigationRevision`. Read project metadata for the revision used to change
the project title. On HTTP 409 with `REVISION_CONFLICT`, reload and reconcile
the current data before retrying.

## Connect an MCP client

Build Lorendoc with `npm run build` and start the application server. Configure
your client to launch the adapter through stdio.

```json
{
  "mcpServers": {
    "lorendoc": {
      "command": "node",
      "args": ["/path/to/lorendoc/dist/service/mcp.js"],
      "env": {
        "LORENDOC_API_ORIGIN": "http://127.0.0.1:3000",
        "LORENDOC_API_TOKEN": "REPLACE_WITH_A_GENERATED_TOKEN"
      }
    }
  }
}
```

Inject the actual token using your client's secret management. The adapter
supports loopback HTTP and HTTPS and delegates permissions to Lorendoc. Start
with `list_projects`, then use `get_navigation` and `get_page` to locate source.
The same revision requirements apply to MCP and REST. A tool call returns an
error when the corresponding REST operation rejects the request.

## Author and export a site

1. Use `list_projects` to select an existing project. To provision a new one
   with an administrative grant, use `create_project`.
2. Read `get_navigation` before using `create_page` or `move_page`. For an
   existing page, call `get_page` before using `update_page` with its revision.
   Use `upload_asset` as needed, then call `validate_page` and review
   diagnostics.
3. Call `build_site` after saving and check that its status is `success` or
   `completed_with_warnings`. The response contains a `download` object with the
   REST path, suggested filename and content type. `get_build_status` also
   returns it when there is a successful build to download.
4. Download the ZIP using that path and a bearer token. MCP returns download
   metadata so the client can download the archive over HTTP without putting
   binary data in the conversation.

```bash
curl --fail --show-error \
  -H "Authorization: Bearer $LORENDOC_API_TOKEN" \
  --output guide-website.zip \
  http://127.0.0.1:3000/api/v1/integration/projects/guide/export/website/zip
```

The endpoint serves the last successful build without rebuilding. It returns
`404 BUILD_NOT_FOUND` until a successful build exists. If a newer build fails or
the project has changed since the last build, check `get_build_status` before
shipping the archive. Extract the ZIP and copy the entire directory, including
`static/` and `assets/`, to your static host.
