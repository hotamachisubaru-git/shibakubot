import { SQL } from "bun";
import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";

export const MYSQL_SCHEMA_VERSION = 1;
export type RawLog = { id: number; at: number; actor: string | null; target: string; reason: string | null; delta: string };
export type GuildSnapshot = {
  gid: string; revision: bigint | null; nextLogId: number;
  counts: Map<string, string>; immune: Set<string>; ignored: Set<string>;
  settings: Map<string, string | null>; logs: RawLog[];
};
export type Row = Record<string, unknown>;
export type QueryResult = { rows: Row[]; affectedRows: number };
export type Execute = (query: string, params?: unknown[]) => Promise<QueryResult>;
export interface MySqlDatabase {
  transaction<T>(fn: (query: Execute) => Promise<T>): Promise<T>;
  close(): Promise<void>;
}
export const isGuildId = (id: string): boolean => /^\d{17,20}$/.test(id);
export function checkedGuild(id: string): string {
  if (!isGuildId(id)) throw new Error("[data] Invalid guild ID");
  return id;
}
export function text(value: unknown): string {
  if (typeof value !== "string") throw new Error("[data] Expected text");
  return value;
}
export function keyText(value: unknown): string {
  const result = text(value);
  if (!result.length || [...result].length > 255 || result.includes("\0") || Buffer.from(result).toString("utf8") !== result)
    throw new Error("[data] Invalid or too-long MySQL key");
  return result;
}
export function nullableText(value: unknown): string | null {
  return value === null ? null : text(value);
}
export function integerText(value: unknown): string {
  const result = typeof value === "bigint" ? value.toString() : typeof value === "number" && Number.isSafeInteger(value) ? String(value) : text(value);
  if (!/^-?\d+$/.test(result.trim())) throw new Error("[data] Invalid integer");
  return result;
}
export function safeInteger(value: unknown): number {
  const n = BigInt(integerText(value));
  if (n < BigInt(Number.MIN_SAFE_INTEGER) || n > BigInt(Number.MAX_SAFE_INTEGER)) throw new Error("[data] Unsafe integer");
  return Number(n);
}
export function emptyGuild(gid: string): GuildSnapshot {
  return { gid: checkedGuild(gid), revision: null, nextLogId: 1, counts: new Map(), immune: new Set(), ignored: new Set(), settings: new Map(), logs: [] };
}
export function cloneGuild(s: GuildSnapshot): GuildSnapshot {
  return { ...s, counts: new Map(s.counts), immune: new Set(s.immune), ignored: new Set(s.ignored), settings: new Map(s.settings), logs: s.logs.slice() };
}
const compare = (a: string,b: string): number => a < b ? -1 : a > b ? 1 : 0;
export function canonicalGuild(s: GuildSnapshot) {
  return {
    gid: s.gid, nextLogId: s.nextLogId,
    counts: [...s.counts.entries()].sort((a,b)=>compare(a[0],b[0])),
    immune: [...s.immune].sort(compare), ignored: [...s.ignored].sort(compare),
    settings: [...s.settings.entries()].sort((a,b)=>compare(a[0],b[0])),
    logs: s.logs.slice().sort((a,b)=>a.id-b.id),
  };
}
export function snapshotHash(snapshots: Iterable<GuildSnapshot>): string {
  const sorted = [...snapshots].sort((a,b)=>compare(a.gid,b.gid)).map(canonicalGuild);
  return createHash("sha256").update(JSON.stringify(sorted), "utf8").digest("hex");
}

export function strictMysqlSettings(env: NodeJS.ProcessEnv = process.env, readCa = (p: string)=>fs.readFileSync(p,"utf8")) {
  const raw = env.SHIBAKUBOT_MYSQL_URL?.trim();
  let parsed: URL;
  try { parsed = new URL(raw ?? ""); } catch { throw new Error("[data] SHIBAKUBOT_MYSQL_URL is missing or invalid"); }
  // Fail closed on typo, wrong database, root account or URI options that could bypass TLS.
  if (parsed.protocol !== "mysql:" || parsed.pathname !== "/shibakubot" || !parsed.hostname ||
      parsed.username !== "shibakubot_pc2" || !parsed.password || parsed.hash || parsed.search)
    throw new Error("[data] MySQL URL must target shibakubot with its dedicated shibakubot_pc2 account; URI options are not allowed");
  const caPath = env.SHIBAKUBOT_MYSQL_TLS_CA_FILE?.trim();
  if (!caPath || !path.isAbsolute(caPath)) throw new Error("[data] SHIBAKUBOT_MYSQL_TLS_CA_FILE must be absolute");
  let ca: string;
  try {
    ca = readCa(caPath);
    if (!ca.includes("-----BEGIN CERTIFICATE-----") || ca.includes("PRIVATE KEY-----")) throw new Error();
  } catch { throw new Error("[data] Unable to read the public MySQL CA certificate"); }
  return { url: parsed.toString(), adapter: "mysql" as const, max: 4, bigint: true,
    connectionTimeout: 5, idleTimeout: 30, allowPublicKeyRetrieval: false,
    tls: { ca, rejectUnauthorized: true, serverName: parsed.hostname } };
}

export function createMySqlDatabase(env: NodeJS.ProcessEnv = process.env): MySqlDatabase {
  const sql = new SQL(strictMysqlSettings(env));
  return {
    async transaction<T>(fn: (query: Execute)=>Promise<T>): Promise<T> {
      return await sql.begin(async tx => {
        const execute: Execute = async (query, params = []) => {
          const result = await tx.unsafe(query, params as any[]);
          return { rows: Array.from(result as unknown as Row[]), affectedRows: Number((result as any).affectedRows ?? 0) };
        };
        return await fn(execute);
      }) as T;
    },
    async close() { await sql.close({timeout: 5}); }
  };
}
const tables = ["sbk_guilds","sbk_counts","sbk_immune","sbk_ignored_users","sbk_settings","sbk_logs"] as const;
export async function readSnapshots(query: Execute): Promise<Map<string,GuildSnapshot>> {
  const states = new Map<string,GuildSnapshot>();
  for (const row of (await query("SELECT guild_id,revision,next_log_id FROM sbk_guilds")).rows) {
    const s = emptyGuild(text(row.guild_id));
    s.revision = BigInt(integerText(row.revision));
    s.nextLogId = safeInteger(row.next_log_id);
    if (s.revision < 1n || s.nextLogId < 1 || states.has(s.gid)) throw new Error("[data] Invalid guild revision or log sequence");
    states.set(s.gid,s);
  }
  const get = (row: Row) => {
    const s = states.get(text(row.guild_id));
    if (!s) throw new Error("[data] Orphaned MySQL guild row");
    return s;
  };
  for (const row of (await query("SELECT guild_id,user_id,count_text FROM sbk_counts")).rows) get(row).counts.set(keyText(row.user_id),integerText(row.count_text));
  for (const row of (await query("SELECT guild_id,user_id FROM sbk_immune")).rows) get(row).immune.add(keyText(row.user_id));
  for (const row of (await query("SELECT guild_id,user_id FROM sbk_ignored_users")).rows) get(row).ignored.add(keyText(row.user_id));
  for (const row of (await query("SELECT guild_id,setting_key,setting_value FROM sbk_settings")).rows) get(row).settings.set(keyText(row.setting_key),nullableText(row.setting_value));
  for (const row of (await query("SELECT guild_id,log_id,at_ms,actor,target,reason,delta_text FROM sbk_logs ORDER BY guild_id,log_id")).rows) {
    const s = get(row);
    const log: RawLog = { id:safeInteger(row.log_id), at:safeInteger(row.at_ms), actor:row.actor===null?null:keyText(row.actor), target:keyText(row.target), reason:nullableText(row.reason), delta:integerText(row.delta_text) };
    if (log.id<1 || log.id>=s.nextLogId || (s.logs[s.logs.length-1]?.id ?? 0)>=log.id) throw new Error("[data] Invalid MySQL log sequence");
    s.logs.push(log);
  }
  return states;
}

export async function ensureEmptyAndImport(db: MySqlDatabase, source: Map<string,GuildSnapshot>): Promise<string> {
  if (!source.size) throw new Error("[migration] Source contains zero guilds");
  const digest = snapshotHash(source.values());
  return db.transaction(async query => {
    // Serialize import attempts using metadata primary key, then verify target absence.
    // It remains invisible until the transaction commits and is rolled back on any failure.
    await query("INSERT INTO sbk_import_meta(id,schema_version,guild_count,source_hash) VALUES (1,?,?,?)", [MYSQL_SCHEMA_VERSION,source.size,digest]);
    for (const table of tables) {
      // table names are only constants above, never provided by users.
      const count = (await query("SELECT COUNT(*) AS total FROM " + table)).rows[0]?.total;
      if (safeInteger(count) !== 0) throw new Error("[migration] Target is not empty; refusing overwrite");
    }
    for (const s of source.values()) {
      await persistChange(query, emptyGuild(s.gid), s);
    }
    const imported = await readSnapshots(query);
    if (imported.size !== source.size || snapshotHash(imported.values()) !== digest)
      throw new Error("[migration] Verification mismatch; transaction rolled back");
    return digest;
  });
}

async function persistChange(query: Execute, old: GuildSnapshot, next: GuildSnapshot): Promise<void> {
  const gid = checkedGuild(next.gid);
  if (next.nextLogId < 1 || !Number.isSafeInteger(next.nextLogId)) throw new Error("[data] Invalid next log ID");
  if (old.revision === null) {
    await query("INSERT INTO sbk_guilds(guild_id,revision,next_log_id) VALUES (?,1,?)",[gid,next.nextLogId]);
  } else {
    const result = await query("UPDATE sbk_guilds SET revision=revision+1,next_log_id=? WHERE guild_id=? AND revision=?",[next.nextLogId,gid,old.revision.toString()]);
    if (result.affectedRows!==1) throw new Error("[data] MySQL revision conflict");
  }
  // For normal mutations, issue only changed rows; old and new remain isolated until commit.
  for (const key of old.counts.keys()) if (!next.counts.has(key)) await query("DELETE FROM sbk_counts WHERE guild_id=? AND user_id=?",[gid,key]);
  for (const [key,value] of next.counts) if (old.counts.get(key)!==value) {
    await query("INSERT INTO sbk_counts(guild_id,user_id,count_text) VALUES (?,?,?) ON DUPLICATE KEY UPDATE count_text=VALUES(count_text)",[gid,keyText(key),integerText(value)]);
  }
  for (const [table,prev,after] of [["sbk_immune",old.immune,next.immune],["sbk_ignored_users",old.ignored,next.ignored]] as const) {
    for (const key of prev) if (!after.has(key)) await query("DELETE FROM "+table+" WHERE guild_id=? AND user_id=?",[gid,key]);
    for (const key of after) if (!prev.has(key)) await query("INSERT INTO "+table+" (guild_id,user_id) VALUES (?,?)",[gid,keyText(key)]);
  }
  for (const key of old.settings.keys()) if (!next.settings.has(key)) await query("DELETE FROM sbk_settings WHERE guild_id=? AND setting_key=?",[gid,key]);
  for (const [key,value] of next.settings) if (!old.settings.has(key) || old.settings.get(key)!==value) {
    await query("INSERT INTO sbk_settings(guild_id,setting_key,setting_value) VALUES (?,?,?) ON DUPLICATE KEY UPDATE setting_value=VALUES(setting_value)",[gid,keyText(key),nullableText(value)]);
  }
  if (next.logs.length<old.logs.length || old.logs.some((row,i)=>row!==next.logs[i])) throw new Error("[data] Existing logs cannot be changed");
  for (const log of next.logs.slice(old.logs.length)) {
    if (log.id<1 || log.id>=next.nextLogId || !Number.isSafeInteger(log.id) || !Number.isSafeInteger(log.at)) throw new Error("[data] Invalid log ID or time");
    await query("INSERT INTO sbk_logs(guild_id,log_id,at_ms,actor,target,reason,delta_text) VALUES (?,?,?,?,?,?,?)",
      [gid,log.id,log.at,log.actor===null?null:keyText(log.actor),keyText(log.target),nullableText(log.reason),integerText(log.delta)]);
  }
}

export class MysqlGuildStore {
  private states: Map<string,GuildSnapshot>;
  private chains = new Map<string,Promise<unknown>>();
  private unhealthy = new Set<string>();
  private constructor(private db: MySqlDatabase, states: Map<string,GuildSnapshot>) { this.states=states; }
  static async open(db:MySqlDatabase):Promise<MysqlGuildStore> {
    try {
      const states = await db.transaction(async query => {
        const rows = (await query("SELECT schema_version,guild_count,source_hash FROM sbk_import_meta WHERE id=1")).rows;
        if (rows.length!==1 || safeInteger(rows[0].schema_version)!==MYSQL_SCHEMA_VERSION || !/^[a-f0-9]{64}$/.test(text(rows[0].source_hash)))
          throw new Error("[data] Dedicated MySQL DB was not initialized/migrated");
        const loaded = await readSnapshots(query);
        if (loaded.size<safeInteger(rows[0].guild_count) || !loaded.size) throw new Error("[data] Missing imported guild rows");
        return loaded;
      });
      return new MysqlGuildStore(db,states);
    } catch {
      await db.close().catch(()=>{});
      throw new Error("[data] Dedicated MySQL startup failed; confirm TLS, schema and verified migration");
    }
  }
  get(gid:string):GuildSnapshot {
    checkedGuild(gid);
    if (this.unhealthy.has(gid)) throw new Error("[data] Guild store requires restart after an unconfirmed MySQL write");
    return this.states.get(gid) ?? emptyGuild(gid);
  }
  async mutate<T>(gid:string,edit:(draft:GuildSnapshot)=>T):Promise<T> {
    checkedGuild(gid);
    const previous = this.chains.get(gid) ?? Promise.resolve();
    const pending = previous.catch(()=>{}).then(async()=>{
      const old=this.get(gid);
      const next=cloneGuild(old);
      const value=edit(next); // validation errors before writes are not ambiguous commits
      try { await this.db.transaction(query=>persistChange(query,old,next)); }
      catch {
        // The server may have committed before the response was lost. Never report success, retry, or trust stale cache.
        this.unhealthy.add(gid);
        throw new Error("[data] MySQL commit failed or was not confirmed; restart to reload this guild before another operation");
      }
      next.revision=(old.revision??0n)+1n;
      this.states.set(gid,next);
      return value;
    });
    this.chains.set(gid,pending);
    try { return await pending; }
    finally { if (this.chains.get(gid)===pending) this.chains.delete(gid); }
  }
  async verifiedSnapshot(gid:string):Promise<GuildSnapshot> {
    // Capture committed DB state, not a local SQLite file; concurrent writes may occur later.
    checkedGuild(gid);
    const current=this.get(gid);
    return await this.db.transaction(async query=>{
      const snapshots=await readSnapshots(query);
      return cloneGuild(snapshots.get(gid) ?? emptyGuild(gid));
    });
  }
  async close():Promise<void> {
    await Promise.allSettled([...this.chains.values()]);
    await this.db.close();
  }
}
