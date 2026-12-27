# REST API Reference

Requests in this reference use the `/api/v1/integration` prefix. Replace
`{projectSlug}` with the project slug and `{pageId}` with the page ID from
navigation. Each request requires an `Authorization: Bearer` header.

## Discover the contract

Download the OpenAPI document from your Lorendoc server. It describes the
routes, input schemas and access required by each operation. Copy the
[REST API Guide](./rest-api.md#connect-to-lorendoc) setup before running this
command.

```bash
request --output lorendoc-openapi.json "$api/openapi.json"
```

The public documentation site is a static export. Send API requests to the
Lorendoc server where your projects are stored.

## Projects and pages

Paths under a project start with `/projects/{projectSlug}`.

| Method  | Path                      | Use                                                  |
| ------- | ------------------------- | ---------------------------------------------------- |
| `GET`   | `/projects`               | List projects visible to the token                   |
| `POST`  | `/projects`               | Create a project using a global write grant          |
| `GET`   | `/projects/{projectSlug}` | Read project details and revision                    |
| `PATCH` | `/projects/{projectSlug}` | Change the title using the project revision          |
| `GET`   | `/navigation`             | Read the tree, page IDs and navigation revision      |
| `POST`  | `/pages`                  | Create a page using the navigation revision          |
| `GET`   | `/pages/{pageId}`         | Read saved Markdown and its revision                 |
| `PUT`   | `/pages/{pageId}`         | Replace Markdown using the page revision             |
| `PATCH` | `/pages/{pageId}`         | Edit the title or slug using the navigation revision |
| `PATCH` | `/navigation/{pageId}`    | Move a page using the navigation revision            |

The integration can also delete leaf pages. Provide both the page and navigation
revisions in the query parameters described in OpenAPI. Check incoming links
before deleting a page.

## Assets, validation and builds

These paths also start with `/projects/{projectSlug}`.

| Method   | Path                       | Use                                                  |
| -------- | -------------------------- | ---------------------------------------------------- |
| `GET`    | `/assets`                  | List project images                                  |
| `POST`   | `/assets`                  | Upload an image using `fileName` and `contentBase64` |
| `GET`    | `/assets/{assetId}`        | Read an image as base64                              |
| `DELETE` | `/assets/{assetId}`        | Remove an image that is no longer referenced         |
| `GET`    | `/search?query=setup`      | Search page titles, slugs, breadcrumbs and headings  |
| `POST`   | `/pages/{pageId}/validate` | Validate saved Markdown or a draft                   |
| `POST`   | `/build`                   | Build the saved project and return its download path |
| `GET`    | `/build`                   | Check build status, freshness and download path      |
| `GET`    | `/export/website/zip`      | Download the last successful website build           |

Search results and reads require project read access. Editing, uploading and
building require write access. To apply a project logo or favicon, upload the
images and select them in the project's appearance settings. A static export
uses the favicon selected for that project.

## Common responses

- **400** means the request did not match the operation's schema. Check the
  JSON, path parameters or query arguments.
- **401** means the server did not accept the bearer token.
- **403** means the token lacks permission for the operation.
- **404** can mean that the resource is missing or that the project is outside
  the token's scope. `BUILD_NOT_FOUND` means there is no successful build to
  download.
- **409** indicates a conflict. For a revision conflict, reload the resource
  before reconciling your changes. For a running build, check `GET /build`
  before retrying.

Most endpoints return JSON. A successful website download returns
`application/zip` with a filename in `Content-Disposition`.
