import Fastify, {
  type FastifyError,
  type FastifyInstance,
  type FastifyServerOptions,
} from "fastify";

import { registerEditorRoutes } from "./routes/editor.js";
import { AppError } from "./storage/fs.js";
import { registerDevViteRedirect, registerWebApp } from "./web.js";

interface BuildAppOptions {
  logger?: FastifyServerOptions["logger"];
  webRoot?: string;
  dataRoot?: string;
  maxAssetBytes?: number;
}

export function buildApp(options: BuildAppOptions = {}): FastifyInstance {
  const app = Fastify({
    logger: options.logger ?? false,
    // Allow Markdown preview payloads up to the compiler source limit plus JSON wrapping.
    bodyLimit: 1_500_000,
  });

  app.get(
    "/api/v1/health",
    {
      schema: {
        response: {
          200: {
            type: "object",
            additionalProperties: false,
            required: ["status"],
            properties: {
              status: { type: "string", const: "ok" },
            },
          },
        },
      },
    },
    () => ({ status: "ok" as const }),
  );

  void app.register(async (instance) => {
    await registerEditorRoutes(instance, {
      dataRoot: options.dataRoot ?? "data",
      maxAssetBytes: options.maxAssetBytes ?? 5 * 1024 * 1024,
    });
  });

  if (options.webRoot !== undefined) {
    registerWebApp(app, options.webRoot);
  } else {
    registerDevViteRedirect(app);
  }

  app.setErrorHandler((error: FastifyError, request, reply) => {
    const appError = error instanceof AppError ? error : undefined;
    request.log.error({ err: error }, "Request failed");

    const statusCode =
      appError?.statusCode !== undefined
        ? appError.statusCode
        : error.statusCode !== undefined &&
            error.statusCode >= 400 &&
            error.statusCode < 500
          ? error.statusCode
          : 500;

    return reply.status(statusCode).send({
      error: {
        code:
          appError?.code ??
          (statusCode === 500 ? "INTERNAL_SERVER_ERROR" : "REQUEST_ERROR"),
        message:
          statusCode === 500 ? "An unexpected error occurred" : error.message,
        requestId: request.id,
        ...(appError?.details === undefined
          ? {}
          : { details: appError.details }),
      },
    });
  });

  return app;
}
