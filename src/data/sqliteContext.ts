import fs from "node:fs";
import path from "node:path";
import Database from "better-sqlite3";
import { GUILD_DB_ROOT } from "../constants/paths";
import { ensureSchema, buildStatements, type GuildDbStatements } from "./sqliteSchema";

export type CounterMap = Record<string, bigint>;

export type GuildDbContext = {
  db: Database.Database;
  statements: GuildDbStatements;
  settingsCache: Map<string, string | null>;
  countsCache: CounterMap | null;
  immuneCache: Set<string> | null;
  ignoredCache: Set<string> | null;
};

const BIGINT_RE = /^-?\d+$/;
const DATA_DIR = GUILD_DB_ROOT;
const guildDbContexts = new Map<string, GuildDbContext>();

export function coerceBigInt(
  value: unknown,
  fallback: bigint = 0n,
): bigint {
  if (value === undefined) return fallback;
  if (typeof value === "bigint") return value;
  if (typeof value === "number" && Number.isSafeInteger(value)) {
    return BigInt(value);
  }
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (BIGINT_RE.test(trimmed)) {
      return BigInt(trimmed);
    }
  }
  throw new Error("[data] Invalid stored counter value: expected an integer");
}

function ensureDir(dirPath: string): void {
  if (!fs.existsSync(dirPath)) {
    fs.mkdirSync(dirPath, { recursive: true });
  }
}

export function dbPath(gid: string): string {
  ensureDir(DATA_DIR);
  return path.join(DATA_DIR, `${gid}.db`);
}

export function openDb(gid: string): Database.Database {
  const db = new Database(dbPath(gid));
  db.pragma("journal_mode = WAL");
  ensureSchema(db);
  return db;
}

function createGuildDbContext(gid: string): GuildDbContext {
  const db = openDb(gid);
  return {
    db,
    statements: buildStatements(db),
    settingsCache: new Map(),
    countsCache: null,
    immuneCache: null,
    ignoredCache: null,
  };
}

export function getGuildDbContext(gid: string): GuildDbContext {
  const existing = guildDbContexts.get(gid);
  if (existing) {
    return existing;
  }

  const created = createGuildDbContext(gid);
  guildDbContexts.set(gid, created);
  return created;
}

function closeGuildDbContext(gid: string): void {
  const existing = guildDbContexts.get(gid);
  if (!existing) return;

  existing.db.close();
  guildDbContexts.delete(gid);
}

function closeAllGuildDbContexts(): void {
  for (const gid of [...guildDbContexts.keys()]) {
    try {
      closeGuildDbContext(gid);
    } catch (error) {
      // Exit cleanup must still attempt the remaining guild databases.
      console.warn(`[data] Failed to close guild database (guild=${gid})`, error);
    }
  }
}

process.once("exit", () => {
  closeAllGuildDbContexts();
});

export function loadCountsCache(context: GuildDbContext): CounterMap {
  if (context.countsCache) {
    return context.countsCache;
  }

  const counts: CounterMap = {};
  const rows = context.statements.selectAllCounts.all() as Array<{
    userId: string;
    count: unknown;
  }>;
  for (const row of rows) {
    counts[row.userId] = coerceBigInt(row.count);
  }

  context.countsCache = counts;
  return counts;
}

export function loadImmuneCache(context: GuildDbContext): Set<string> {
  if (context.immuneCache) {
    return context.immuneCache;
  }

  const ids = new Set<string>();
  const rows = context.statements.selectAllImmuneIds.all() as Array<{
    userId: string;
  }>;
  for (const row of rows) {
    ids.add(row.userId);
  }

  context.immuneCache = ids;
  return ids;
}

export function loadIgnoredCache(context: GuildDbContext): Set<string> {
  if (context.ignoredCache) {
    return context.ignoredCache;
  }

  const ids = new Set<string>();
  const rows = context.statements.selectAllIgnoredIds.all() as Array<{
    userId: string;
  }>;
  for (const row of rows) {
    ids.add(row.userId);
  }

  context.ignoredCache = ids;
  return ids;
}

export function getCountRow(context: GuildDbContext, userId: string): bigint {
  const row = context.statements.selectCountByUser.get(userId) as
    | { count: unknown }
    | undefined;
  return coerceBigInt(row?.count);
}

export function runGuildMaintenance<T>(
  gid: string,
  task: (db: Database.Database) => T,
): T {
  closeGuildDbContext(gid);
  const db = openDb(gid);
  try {
    return task(db);
  } finally {
    db.close();
  }
}
