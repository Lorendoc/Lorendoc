import { join } from "node:path";

import { z } from "zod";

const logLevelSchema = z.enum([
  "fatal",
  "error",
  "warn",
  "info",
  "debug",
  "trace",
  "silent",
]);

const nodeEnvSchema = z.enum(["development", "test", "production"]);

function defaultLogLevel(
  nodeEnv: z.infer<typeof nodeEnvSchema>,
): z.infer<typeof logLevelSchema> {
  switch (nodeEnv) {
    case "production":
      return "info";
    case "test":
      return "silent";
    case "development":
      return "debug";
  }
}

const configSchema = z
  .object({
    NODE_ENV: nodeEnvSchema.default("development"),
    HOST: z.string().trim().min(1).default("127.0.0.1"),
    PORT: z.coerce.number().int().min(1).max(65_535).default(3000),
    LOG_LEVEL: logLevelSchema.optional(),
    DATA_DIR: z.string().trim().min(1).default("data"),
    EXPORT_DIR: z.string().trim().optional(),
    MAX_ASSET_BYTES: z.coerce
      .number()
      .int()
      .positive()
      .default(5 * 1024 * 1024),
    MAX_IMPORT_BYTES: z.coerce
      .number()
      .int()
      .positive()
      .default(100 * 1024 * 1024),
    MAX_IMPORT_UNCOMPRESSED_BYTES: z.coerce
      .number()
      .int()
      .positive()
      .default(500 * 1024 * 1024),
    MAX_IMPORT_FILES: z.coerce.number().int().positive().default(10_000),
    MAX_IMPORT_FILE_BYTES: z.coerce
      .number()
      .int()
      .positive()
      .default(32 * 1024 * 1024),
    IMPORT_TTL_MS: z.coerce
      .number()
      .int()
      .positive()
      .default(15 * 60 * 1000),
  })
  .transform((value) => ({
    NODE_ENV: value.NODE_ENV,
    HOST: value.HOST,
    PORT: value.PORT,
    LOG_LEVEL: value.LOG_LEVEL ?? defaultLogLevel(value.NODE_ENV),
    DATA_DIR: value.DATA_DIR,
    EXPORT_DIR:
      value.EXPORT_DIR !== undefined && value.EXPORT_DIR.length > 0
        ? value.EXPORT_DIR
        : undefined,
    MAX_ASSET_BYTES: value.MAX_ASSET_BYTES,
    MAX_IMPORT_BYTES: value.MAX_IMPORT_BYTES,
    MAX_IMPORT_UNCOMPRESSED_BYTES: value.MAX_IMPORT_UNCOMPRESSED_BYTES,
    MAX_IMPORT_FILES: value.MAX_IMPORT_FILES,
    MAX_IMPORT_FILE_BYTES: Math.max(
      value.MAX_IMPORT_FILE_BYTES,
      value.MAX_ASSET_BYTES,
    ),
    IMPORT_TTL_MS: value.IMPORT_TTL_MS,
  }));

export type AppConfig = Readonly<{
  NODE_ENV: "development" | "test" | "production";
  HOST: string;
  PORT: number;
  LOG_LEVEL: "fatal" | "error" | "warn" | "info" | "debug" | "trace" | "silent";
  DATA_DIR: string;
  EXPORT_DIR: string | undefined;
  MAX_ASSET_BYTES: number;
  MAX_IMPORT_BYTES: number;
  MAX_IMPORT_UNCOMPRESSED_BYTES: number;
  MAX_IMPORT_FILES: number;
  MAX_IMPORT_FILE_BYTES: number;
  IMPORT_TTL_MS: number;
}>;

export function loadConfig(
  environment: NodeJS.ProcessEnv = process.env,
): AppConfig {
  return configSchema.parse(environment);
}

export function resolveExportRoot(
  dataRoot: string,
  exportDir: string | undefined,
): string {
  if (exportDir === undefined || exportDir.trim().length === 0) {
    return join(dataRoot, "exports");
  }
  return exportDir;
}

export function createLoggerOptions(config: AppConfig): {
  level: AppConfig["LOG_LEVEL"];
  transport?: {
    target: string;
    options: {
      colorize: boolean;
      translateTime: string;
      ignore: string;
    };
  };
} {
  if (config.NODE_ENV === "development") {
    return {
      level: config.LOG_LEVEL,
      transport: {
        target: "pino-pretty",
        options: {
          colorize: true,
          translateTime: "HH:MM:ss.l",
          ignore: "pid,hostname",
        },
      },
    };
  }

  return {
    level: config.LOG_LEVEL,
  };
}
