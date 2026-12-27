# REST API Guide

Use the REST API to maintain documentation without opening the editor. This
walkthrough creates a page from a local Markdown file, builds the project and
downloads a website ZIP. You can run each command yourself or use the same
sequence in a script.

## Connect to Lorendoc

You need a running Lorendoc server, a terminal with Bash, `curl` and `jq`. On
the server, configure the bearer grant with `LORENDOC_INTEGRATION_GRANTS` and
restart Lorendoc. See the
[integration setup instructions](https://github.com/Lorendoc/Lorendoc/blob/main/API_MCP.md#enable-access)
for token generation and grant configuration.

Use a project write grant for the walkthrough. A read grant can browse and
download an existing build. A global write grant, with `"*"` in the grant's
`projects` field, is required to create a project.

```bash
origin=http://127.0.0.1:3000
api="$origin/api/v1/integration"
read -rsp 'Lorendoc bearer token: ' token
printf '\n'

request() {
  curl --fail-with-body --silent --show-error \
    -H "Authorization: Bearer $token" "$@"
}

request "$api/projects" | jq '.items[] | {slug, title}'
```

For a remote installation, use the HTTPS origin configured by your
administrator. Keep the token out of Markdown, source control and URLs.

## Select or create a project

Set `project` to an existing project slug from the previous command. To create
the example project first, run this request with an administrative grant.

```bash
project=product-guide

request -H 'Content-Type: application/json' \
  --data '{"title":"Product Guide","slug":"product-guide"}' \
  "$api/projects"
```

Once the project exists, you can use a write token scoped to that project for
the remaining requests.

## Create and edit a page

Read navigation to get the current tree revision. Pass it as `baseRevision` when
adding a page. Use `parentId: null` for a top-level page or use the ID of an
existing page to create a child.

```bash
project=product-guide
project_url="$api/projects/$project"
navigation_revision=$(request "$project_url/navigation" | jq -er '.revision')

page=$(jq -n --arg revision "$navigation_revision" \
  '{title:"Installation",parentId:null,baseRevision:$revision}' |
  request -H 'Content-Type: application/json' --data-binary @- "$project_url/pages")

page_id=$(jq -er '.id' <<< "$page")
page_url="$project_url/pages/$page_id"
```

Save the following Markdown as `installation.md`.

```markdown
# Installation

## Requirements

Install Docker before starting the application.

## Next step

Start the application and open the editor.
```

Read the page before editing it. The page revision is separate from the
navigation revision. Use the page revision when saving Markdown.

```bash
page_revision=$(request "$page_url" | jq -er '.revision')

jq -n --rawfile markdown installation.md --arg revision "$page_revision" \
  '{content:$markdown,baseRevision:$revision}' |
  request -X PUT -H 'Content-Type: application/json' --data-binary @- "$page_url"
```

For an existing page, find its ID in `GET /navigation` and skip the creation
request. If you get `409 REVISION_CONFLICT`, reload the page or navigation and
reconcile the current data with your changes before retrying.

## Validate and build

Validate the saved page and review the diagnostics. To check a draft without
saving it, pass its Markdown in the request's `source` field.

```bash
request -H 'Content-Type: application/json' --data '{}' \
  "$page_url/validate" | jq '{valid, diagnostics}'

build=$(request -X POST "$project_url/build")
jq '{status, warnings, errors, download}' <<< "$build"
```

Review warnings before shipping the result. A build can return HTTP 200 with a
failed status, so use the result's `status` to decide whether to continue.

## Download the website

After a successful build, use `download.path` with the same server origin and a
bearer token. The check below accepts successful builds with or without warnings
and refuses to download an older build after a failed attempt.

```bash
if download_path=$(jq -er \
  'select(.status == "success" or .status == "completed_with_warnings") | .download.path' \
  <<< "$build"); then
  request --output website.zip "$origin$download_path"
fi
```

Extract the archive and upload the entire directory to a static host. Keep the
folders alongside `index.html`. The archive contains the published site. Use
source project export when you need the original Markdown and project
configuration for backup or migration.

See the [REST API Reference](./rest-reference.md) for additional operations and
common error responses.
