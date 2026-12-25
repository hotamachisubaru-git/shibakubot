import fs from "node:fs";
import { getGuildDbContext, runGuildMaintenance, dbPath, loadCountsCache, loadImmuneCache, loadIgnoredCache, getCountRow, coerceBigInt, type CounterMap } from "./sqliteContext";
export { openDb, getGuildDbContext, runGuildMaintenance, coerceBigInt } from "./sqliteContext";
export type { GuildDbContext, CounterMap } from "./sqliteContext";
export type { GuildDbStatements } from "./sqliteSchema";

export type SbkLogRow = {
  id: number;
  at: number;
  actor: string | null;
  target: string;
  reason: string | null;
  delta: bigint;
};
export type CountRankingEntry = readonly [userId: string, count: bigint];
export type GuildStatsSnapshot = {
  total: bigint;
  members: number;
  immune: number;
};
export type GuildDbInfo = {
  counts: number;
  immune: number;
  logs: number;
  settings: number;
  sizeBytes: number;
};

function toBigIntInput(value: bigint | number): bigint {
  if (typeof value === "bigint") return value;
  if (!Number.isFinite(value)) return 0n;
  return BigInt(Math.trunc(value));
}

function toDbText(value: bigint): string {
  return value.toString();
}

export function parseSettingBoolean(
  raw: string | null,
  fallback: boolean,
): boolean {
  if (raw === null) return fallback;
  return raw.toLowerCase() === "true";
}

function sumCounts(counts: CounterMap): bigint {
  let total = 0n;
  for (const value of Object.values(counts)) {
    total += value;
  }
  return total;
}

export function getAllCounts(gid: string): CounterMap {
  return { ...loadCountsCache(getGuildDbContext(gid)) };
}

export function getUserCount(gid: string, userId: string): bigint {
  const context = getGuildDbContext(gid);
  if (context.countsCache) {
    return context.countsCache[userId] ?? 0n;
  }
  return getCountRow(context, userId);
}

export function getTrackedUserCount(gid: string): number {
  const context = getGuildDbContext(gid);
  if (context.countsCache) {
    return Object.keys(context.countsCache).length;
  }

  const row = context.statements.countTrackedUsers.get() as
    | { count: number }
    | undefined;
  return row?.count ?? 0;
}

export function getCountRankingPage(
  gid: string,
  offset: number,
  limit: number,
): CountRankingEntry[] {
  const rows = getGuildDbContext(gid).statements.selectRankedCountsPage.all(
    limit,
    offset,
  ) as Array<{
    userId: string;
    count: unknown;
  }>;

  return rows.map(
    (row) => [row.userId, coerceBigInt(row.count)] as CountRankingEntry,
  );
}

export function getTopCountEntries(
  gid: string,
  limit: number,
): CountRankingEntry[] {
  return getCountRankingPage(gid, 0, limit);
}

export function getImmuneList(gid: string): string[] {
  return [...loadImmuneCache(getGuildDbContext(gid))];
}

export function getIgnoredUserList(gid: string): string[] {
  return [...loadIgnoredCache(getGuildDbContext(gid))];
}

export function getGuildStatsSnapshot(gid: string): GuildStatsSnapshot {
  const context = getGuildDbContext(gid);
  const counts = loadCountsCache(context);
  const immune = loadImmuneCache(context);

  return {
    total: sumCounts(counts),
    members: Object.keys(counts).length,
    immune: immune.size,
  };
}

export function getRecentLogs(gid: string, limit = 20): SbkLogRow[] {
  const rows = getGuildDbContext(gid).statements.selectRecentLogs.all(limit) as Array<{
    id: number;
    at: number;
    actor: string | null;
    target: string;
    reason: string | null;
    delta: unknown;
  }>;

  return rows.map((row) => ({
    ...row,
    delta: coerceBigInt(row.delta),
  }));
}

export function getLogCount(gid: string): number {
  const row = getGuildDbContext(gid).statements.countLogs.get() as
    | { count: number }
    | undefined;
  return row?.count ?? 0;
}

export function addCountGuild(
  gid: string,
  userId: string,
  by: bigint | number = 1,
  actor?: string,
  reason?: string,
): bigint {
  const context = getGuildDbContext(gid);
  const tx = context.db.transaction(() => {
    const delta = toBigIntInput(by);
    const current = context.countsCache
      ? (context.countsCache[userId] ?? 0n)
      : getCountRow(context, userId);
    const next = current + delta;

    context.statements.upsertCount.run(userId, toDbText(next));
    context.statements.insertLog.run(
      Date.now(),
      actor ?? null,
      userId,
      reason ?? null,
      toDbText(delta),
    );

    if (context.countsCache) {
      context.countsCache[userId] = next;
    }

    return next;
  });

  return tx();
}

export function setCountGuild(
  gid: string,
  userId: string,
  value: bigint | number,
): bigint {
  const context = getGuildDbContext(gid);
  const next = toBigIntInput(value);
  const clamped = next < 0n ? 0n : next;

  context.statements.upsertCount.run(userId, toDbText(clamped));

  if (context.countsCache) {
    context.countsCache[userId] = clamped;
  }

  return clamped;
}

export function resetAllCounts(gid: string): void {
  const context = getGuildDbContext(gid);
  context.statements.resetAllCounts.run();

  if (!context.countsCache) {
    return;
  }

  for (const userId of Object.keys(context.countsCache)) {
    context.countsCache[userId] = 0n;
  }
}

export function addImmuneId(gid: string, userId: string): boolean {
  const context = getGuildDbContext(gid);
  const added = context.statements.insertImmuneId.run(userId).changes > 0;
  if (added && context.immuneCache) {
    context.immuneCache.add(userId);
  }
  return added;
}

export function removeImmuneId(gid: string, userId: string): boolean {
  const context = getGuildDbContext(gid);
  const removed = context.statements.deleteImmuneId.run(userId).changes > 0;
  if (removed && context.immuneCache) {
    context.immuneCache.delete(userId);
  }
  return removed;
}

export function isImmune(gid: string, userId: string): boolean {
  const context = getGuildDbContext(gid);
  if (context.immuneCache) {
    return context.immuneCache.has(userId);
  }
  return !!context.statements.selectImmuneId.get(userId);
}

export function addIgnoredUserId(gid: string, userId: string): boolean {
  const context = getGuildDbContext(gid);
  const added = context.statements.insertIgnoredId.run(userId).changes > 0;
  if (added && context.ignoredCache) {
    context.ignoredCache.add(userId);
  }
  return added;
}

export function removeIgnoredUserId(gid: string, userId: string): boolean {
  const context = getGuildDbContext(gid);
  const removed = context.statements.deleteIgnoredId.run(userId).changes > 0;
  if (removed && context.ignoredCache) {
    context.ignoredCache.delete(userId);
  }
  return removed;
}

export function isIgnoredUser(gid: string, userId: string): boolean {
  const context = getGuildDbContext(gid);
  if (context.ignoredCache) {
    return context.ignoredCache.has(userId);
  }
  return !!context.statements.selectIgnoredId.get(userId);
}

export function getGuildDbInfo(gid: string): GuildDbInfo {
  return runGuildMaintenance(gid, (db) => {
    const countRow = db
      .prepare("SELECT COUNT(*) AS count FROM counts")
      .get() as { count: number } | undefined;
    const immuneRow = db
      .prepare("SELECT COUNT(*) AS count FROM immune")
      .get() as { count: number } | undefined;
    const logRow = db
      .prepare("SELECT COUNT(*) AS count FROM logs")
      .get() as { count: number } | undefined;
    const settingsRow = db
      .prepare("SELECT COUNT(*) AS count FROM settings")
      .get() as { count: number } | undefined;
    const fullPath = dbPath(gid);

    return {
      counts: countRow?.count ?? 0,
      immune: immuneRow?.count ?? 0,
      logs: logRow?.count ?? 0,
      settings: settingsRow?.count ?? 0,
      sizeBytes: fs.existsSync(fullPath) ? fs.statSync(fullPath).size : 0,
    };
  });
}

export function checkpointGuildDb(gid: string): void {
  runGuildMaintenance(gid, (db) => {
    const result = db.pragma("wal_checkpoint(TRUNCATE)") as Array<{ busy: number }>;
    if (result[0]?.busy !== 0) {
      throw new Error(`[data] WAL checkpoint did not complete (guild=${gid})`);
    }
  });
}

export function vacuumGuildDb(gid: string): void {
  runGuildMaintenance(gid, (db) => {
    db.exec("VACUUM");
  });
}
