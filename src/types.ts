export interface Env {
  ENGINE: DurableObjectNamespace;
  ADMIN_PASSWORD: string;
  SECRET: string;
}

export interface Account {
  id: string;
  label: string;
  tokenEnc: string;
  enabled: boolean;
}

export interface Target {
  id: string;
  name: string;
  guildId: string;
  channelId: string;
  messageId: string;
  customId: string;
  labelMatch: string;
  regex: string;
  enabled: boolean;
}

export interface Options {
  mode: "callback" | "deferred";
  delayMs: number;
  retries: number;
  retryDelayMs: number;
  pressAll: boolean;
  dedupeMs: number;
  useInteractionEvents: boolean;
}

export interface Config {
  targets: Target[];
  accounts: Account[];
  options: Options;
}

export interface LogEntry {
  t: number;
  level: "info" | "press" | "warn" | "error";
  account?: string;
  target?: string;
  latency?: number;
  msg: string;
}

export function defaultConfig(): Config {
  return {
    targets: [],
    accounts: [],
    options: {
      mode: "callback",
      delayMs: 0,
      retries: 3,
      retryDelayMs: 120,
      pressAll: false,
      dedupeMs: 8000,
      useInteractionEvents: true
    }
  };
}
