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

## Keep a copy of the source

Use source project export to transfer Markdown, navigation and images to another
Lorendoc installation. Keep that archive alongside backups of your data volume.
Website exports are for hosting the published pages.
