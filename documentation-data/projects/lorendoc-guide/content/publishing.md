# Publishing

## Build and preview

Save the pages you want to publish. Open **Build & Export**, build the project
and review the reported warnings. Use the build preview to follow links and
check images and search before sharing the site.

## Export a static website

Download the website ZIP or export it to a folder. The output contains
standalone HTML, styles, scripts and images. Serve the whole directory with a
static host such as Nginx or GitHub Pages. This guide is hosted on GitHub Pages
under a repository subpath.

For a source installation, you can build a saved project from the command line.
Use an output directory that does not already exist.

```bash
node dist/service/build-site.js --data-dir data --project docs --output website
```

## Publish a build created through REST or MCP

Create and update pages through REST or MCP, then request a static build. Use
the [REST walkthrough](./rest-api.md) to download the resulting website ZIP.
Extract it and serve the full directory, including `index.html`, `static/`, and
any page and asset directories. On your own Nginx server, you can copy that
output to the site directory to publish it without Git.

## Publish to GitHub Pages

This guide is generated from the source project in `documentation-data/`. The
Lorendoc repository runs its Pages workflow when a release tag is pushed for a
commit on `main`. The workflow builds the guide, uploads the static output as a
Pages artifact and deploys it.

For your own documentation, choose GitHub Actions as the Pages source in a
separate repository. GitHub Pages has no upload form for website ZIPs. To
publish without a commit for every export, configure a workflow once that
fetches an extracted static build or downloads and extracts a ZIP from an
accessible artifact source. Upload the resulting directory with
`actions/upload-pages-artifact` and deploy it with `actions/deploy-pages`. The
published artifact must have `index.html` at its root.

## Keep a copy of the source

Use source project export to transfer Markdown, navigation and images to another
Lorendoc installation. Keep that archive alongside backups of your data volume.
Website exports are for hosting the published pages.
