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
    MAX_ASSET_BYTES: z.coerce
      .number()
      .int()
      .positive()
      .default(5 * 1024 * 1024),
  })
  .transform((value) => ({
    NODE_ENV: value.NODE_ENV,
    HOST: value.HOST,
    PORT: value.PORT,
    LOG_LEVEL: value.LOG_LEVEL ?? defaultLogLevel(value.NODE_ENV),
    DATA_DIR: value.DATA_DIR,
    MAX_ASSET_BYTES: value.MAX_ASSET_BYTES,
  }));

export type AppConfig = Readonly<{
  NODE_ENV: "development" | "test" | "production";
  HOST: string;
  PORT: number;
  LOG_LEVEL: "fatal" | "error" | "warn" | "info" | "debug" | "trace" | "silent";
  DATA_DIR: string;
  MAX_ASSET_BYTES: number;
}>;

export function loadConfig(
  environment: NodeJS.ProcessEnv = process.env,
): AppConfig {
  return configSchema.parse(environment);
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
