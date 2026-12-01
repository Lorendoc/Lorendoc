# Lorendoc

Lorendoc is an open-source, self-hosted documentation management platform. It is
designed around Markdown content.

## Requirements

- Node.js 24 LTS (the exact development version is in `.node-version`);

## Getting started

```bash
npm install
npm run dev
```

During development, Fastify listens on `http://127.0.0.1:3000` and Vite on
`http://127.0.0.1:5173`. Vite proxies `/api` to Fastify. Configuration is
documented in `.env.example`; environment files are not loaded by the backend
automatically.

For production:

```bash
npm run build
npm start
```

One Fastify process then serves the web application and REST API from
`http://127.0.0.1:3000` by default.

## Commands

- `npm run dev` — run the backend and Vite development server.
- `npm run build` — create the Lorendoc application build.
- `npm start` — run the production application from `dist/`.
- `npm run lint` — run ESLint.
- `npm run typecheck` — type-check server, tests, and web source.
- `npm test` — run available tests.
- `npm run format` — format supported files with Prettier.
- `npm run format:check` — verify formatting without changing files.

The application build is not a user documentation build. The future
documentation Builder will write independent static output to a separate
location.

## License

Lorendoc is licensed under the [MIT License](LICENSE).
