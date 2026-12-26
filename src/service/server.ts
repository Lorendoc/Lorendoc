import { fileURLToPath } from "node:url";

import type { FastifyInstance } from "fastify";

import { buildApp } from "./app.js";
import {
  createLoggerOptions,
  loadConfig,
  resolveExportRoot,
} from "./config.js";
import { ProjectStore } from "./projects/store.js";

const shutdownTimeoutMs = 10_000;
const productionWebRoot = fileURLToPath(new URL("../static", import.meta.url));

function writeStartupError(error: unknown): void {
  const errorType = error instanceof Error ? error.name : "UnknownError";

  process.stderr.write(
    `${JSON.stringify({
      level: "error",
      message: "Lorendoc failed to start",
      errorType,
    })}\n`,
  );
}

function registerShutdown(app: FastifyInstance): void {
  let shuttingDown = false;

  const shutdown = (signal: NodeJS.Signals): void => {
    if (shuttingDown) {
      return;
    }

    shuttingDown = true;
    app.log.info({ signal }, "Shutting down Lorendoc");

    const timeout = setTimeout(() => {
      app.log.fatal(
        { timeoutMs: shutdownTimeoutMs },
        "Graceful shutdown timed out",
      );
      process.exit(1);
    }, shutdownTimeoutMs);
    timeout.unref();

    void app
      .close()
      .then(() => {
        clearTimeout(timeout);
        app.log.info("Lorendoc stopped");
      })
      .catch((error: unknown) => {
        clearTimeout(timeout);
        app.log.error({ err: error }, "Failed to stop Lorendoc");
        process.exitCode = 1;
      });
  };

  process.once("SIGINT", shutdown);
  process.once("SIGTERM", shutdown);
}

async function start(): Promise<void> {
  let app: FastifyInstance | undefined;

  try {
    const config = loadConfig();
    const logger = createLoggerOptions(config);

    const exportRoot = resolveExportRoot(config.DATA_DIR, config.EXPORT_DIR);
    const sharedOptions = {
      logger,
      dataRoot: config.DATA_DIR,
      integrationGrants: process.env.LORENDOC_INTEGRATION_GRANTS,
      exportRoot,
      maxAssetBytes: config.MAX_ASSET_BYTES,
      maxImportBytes: config.MAX_IMPORT_BYTES,
      maxImportUncompressedBytes: config.MAX_IMPORT_UNCOMPRESSED_BYTES,
      maxImportFiles: config.MAX_IMPORT_FILES,
      maxImportFileBytes: config.MAX_IMPORT_FILE_BYTES,
      importTtlMs: config.IMPORT_TTL_MS,
    };

    app =
      config.NODE_ENV === "production"
        ? buildApp({
            ...sharedOptions,
            webRoot: productionWebRoot,
          })
        : buildApp(sharedOptions);

    registerShutdown(app);

    const projectStore = new ProjectStore(config.DATA_DIR, app.log, exportRoot);
    await projectStore.initialize();
    const projectCount = await projectStore.countProjects();

    app.log.info("Starting Lorendoc");
    app.log.info(`Environment: ${config.NODE_ENV}`);
    app.log.info(`Log level: ${config.LOG_LEVEL}`);
    app.log.info(`Data directory: ${config.DATA_DIR}`);
    app.log.info(`Export directory: ${exportRoot}`);
    app.log.info(`Loaded projects: ${String(projectCount)}`);

    await app.listen({
      host: config.HOST,
      port: config.PORT,
      listenTextResolver: (address) => `Server listening on ${address}`,
    });
  } catch (error: unknown) {
    if (app === undefined) {
      writeStartupError(error);
    } else {
      app.log.error({ err: error }, "Lorendoc failed to start");
      await app.close();
    }

    process.exitCode = 1;
  }
}

void start();
