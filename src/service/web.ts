import { statSync } from "node:fs";
import { extname, join } from "node:path";

import fastifyStatic from "@fastify/static";
import type { FastifyInstance } from "fastify";

function assertWebBuild(webRoot: string): void {
  const indexPath = join(webRoot, "index.html");

  try {
    if (!statSync(indexPath).isFile()) {
      throw new Error("index.html is not a file");
    }
  } catch (error: unknown) {
    throw new Error(`Lorendoc web build is missing at ${indexPath}`, {
      cause: error,
    });
  }
}

function isApiPath(pathname: string): boolean {
  return pathname === "/api" || pathname.startsWith("/api/");
}

function acceptsHtml(acceptHeader: string | undefined): boolean {
  return (
    acceptHeader
      ?.split(",")
      .some((value) => value.trim().startsWith("text/html")) ?? false
  );
}

export function registerWebApp(app: FastifyInstance, webRoot: string): void {
  assertWebBuild(webRoot);

  void app.register(fastifyStatic, {
    root: webRoot,
    dotfiles: "deny",
    index: "index.html",
  });

  app.setNotFoundHandler((request, reply) => {
    const pathname = new URL(request.url, "http://lorendoc.local").pathname;

    if (isApiPath(pathname)) {
      return reply.status(404).send({
        error: {
          code: "NOT_FOUND",
          message: "API route not found",
          requestId: request.id,
        },
      });
    }

    const isBrowserNavigation =
      (request.method === "GET" || request.method === "HEAD") &&
      extname(pathname) === "" &&
      acceptsHtml(request.headers.accept);

    if (isBrowserNavigation) {
      return reply.type("text/html; charset=utf-8").sendFile("index.html");
    }

    return reply.status(404).send({
      error: {
        code: "NOT_FOUND",
        message: "Resource not found",
        requestId: request.id,
      },
    });
  });
}

/**
 * In development Fastify serves only the API. Browser navigations to the API
 * port are redirected to the Vite UI so localhost:3000 is not a dead end.
 */
export function registerDevViteRedirect(app: FastifyInstance): void {
  const vitePort = process.env.VITE_DEV_PORT ?? "5173";
  const viteOrigin = `http://127.0.0.1:${vitePort}`;

  app.setNotFoundHandler((request, reply) => {
    const url = new URL(request.url, "http://lorendoc.local");
    const pathname = url.pathname;

    if (isApiPath(pathname)) {
      return reply.status(404).send({
        error: {
          code: "NOT_FOUND",
          message: "API route not found",
          requestId: request.id,
        },
      });
    }

    const isBrowserNavigation =
      (request.method === "GET" || request.method === "HEAD") &&
      extname(pathname) === "" &&
      acceptsHtml(request.headers.accept);

    if (isBrowserNavigation) {
      return reply.redirect(
        `${viteOrigin}${url.pathname}${url.search}${url.hash}`,
      );
    }

    return reply.status(404).send({
      error: {
        code: "NOT_FOUND",
        message: "Resource not found",
        requestId: request.id,
      },
    });
  });
}
