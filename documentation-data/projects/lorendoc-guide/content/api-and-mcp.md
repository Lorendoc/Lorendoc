# API and MCP

Use the REST API or MCP adapter to work with saved Lorendoc projects from
scripts and clients. Both use project permissions configured on the server.

- Follow the [REST API Guide](./rest-api.md) to create and edit pages from a
  terminal and download the built website.
- Use the [REST API Reference](./rest-reference.md) to look up endpoints,
  permissions and errors.
- See the
  [MCP configuration](https://github.com/Lorendoc/Lorendoc/blob/main/API_MCP.md#connect-an-mcp-client)
  to connect an AI client.

## Start with read access

Configure a bearer grant for the project you want a client to read. After you
set the client token, you can list its permitted projects.

```bash
curl -H "Authorization: Bearer $LORENDOC_API_TOKEN" \
  http://127.0.0.1:3000/api/v1/integration/projects
```

From an MCP client, start with `list_projects`, then use `get_navigation` to
find a page and `get_page` to read its saved Markdown.

## Protect existing edits

Read the current revision before replacing Markdown. If another author saves
first, reload the page and reconcile the changes before trying again.

## Download the finished site

After you save and validate the pages, call `build_site`. Once the build
succeeds, use the returned `download.path` with a bearer token to download the
finished website as a ZIP file. Extract it and copy the entire directory to the
static host of your choice.

See the
[integration setup guide](https://github.com/Lorendoc/Lorendoc/blob/main/API_MCP.md)
for token configuration, OpenAPI and the MCP client command.
