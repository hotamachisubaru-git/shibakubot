// SQLite remains available for offline tests and explicit recovery. MySQL is authoritative
// when enabled: load committed rows before Discord starts; await every persistent mutation.
import * as sqlite from "./sqliteStore";
import { MysqlGuildStore, createMySqlDatabase, canonicalGuild, type MySqlDatabase } from "./mysqlGuildStore";

export { coerceBigInt, parseSettingBoolean } from "./sqliteStore";
export type { CounterMap, SbkLogRow, CountRankingEntry, GuildStatsSnapshot, GuildDbInfo } from "./sqliteStore";
let mysql: MysqlGuildStore | null = null;
export function getStorageBackend(): "sqlite"|"mysql" {
  const configured=process.env.SHIBAKUBOT_STORAGE?.trim() || "sqlite";
  if (configured!=="sqlite" && configured!=="mysql") throw new Error("[data] SHIBAKUBOT_STORAGE must be sqlite or mysql");
  return configured;
}
function remote(): MysqlGuildStore|null {
  if (getStorageBackend()==="sqlite") return null;
  if (!mysql) throw new Error("[data] MySQL store has not completed startup; SQLite fallback is disabled");
  return mysql;
}
export async function initializeGuildStorage(factory: ()=>MySqlDatabase=createMySqlDatabase):Promise<void> {
  if (getStorageBackend()==="mysql" && !mysql) mysql=await MysqlGuildStore.open(factory());
}
export async function closeGuildStorage():Promise<void> {
  if (!mysql) return;
  const current=mysql;
  mysql=null;
  await current.close();
}
const toInteger = (n:bigint|number):bigint => typeof n==="bigint"?n:Number.isFinite(n)?BigInt(Math.trunc(n)):0n;
const asBigInt = sqlite.coerceBigInt;

export function getAllCounts(gid:string):sqlite.CounterMap {
  const store=remote();
  return store?Object.fromEntries([...store.get(gid).counts].map(([id,value])=>[id,asBigInt(value)])):sqlite.getAllCounts(gid);
}
export function getUserCount(gid:string,id:string):bigint {
  const store=remote(); return store?asBigInt(store.get(gid).counts.get(id)):sqlite.getUserCount(gid,id);
}
export function getTrackedUserCount(gid:string):number {
  const store=remote();return store?store.get(gid).counts.size:sqlite.getTrackedUserCount(gid);
}
export function getCountRankingPage(gid:string,offset:number,limit:number):sqlite.CountRankingEntry[] {
  const store=remote();
  if (!store) return sqlite.getCountRankingPage(gid,offset,limit);
  // Preserve SQLite's exact LENGTH(count) DESC, count DESC, userId ASC order.
  return [...store.get(gid).counts].sort(([aId,a],[bId,b])=>b.length-a.length || (a<b?1:a>b?-1:0) || (aId<bId?-1:aId>bId?1:0)).slice(offset,offset+limit).map(([id,count])=>[id,asBigInt(count)] as const);
}
export function getTopCountEntries(gid:string,limit:number) {return getCountRankingPage(gid,0,limit);}
export function getImmuneList(gid:string):string[] {
  const store=remote();return store?[...store.get(gid).immune]:sqlite.getImmuneList(gid);
}
export function getIgnoredUserList(gid:string):string[] {
  const store=remote();return store?[...store.get(gid).ignored]:sqlite.getIgnoredUserList(gid);
}
export function getGuildStatsSnapshot(gid:string):sqlite.GuildStatsSnapshot {
  const store=remote();
  if (!store) return sqlite.getGuildStatsSnapshot(gid);
  const s=store.get(gid);let total=0n;
  for (const count of s.counts.values()) total+=asBigInt(count);
  return {total,members:s.counts.size,immune:s.immune.size};
}
export function getRecentLogs(gid:string,limit=20):sqlite.SbkLogRow[] {
  const store=remote();
  return store?store.get(gid).logs.slice(Math.max(0,store.get(gid).logs.length-limit)).reverse().map(l=>({...l,delta:asBigInt(l.delta)})):sqlite.getRecentLogs(gid,limit);
}
export function getLogCount(gid:string):number {
  const store=remote(); return store?store.get(gid).logs.length:sqlite.getLogCount(gid);
}
export async function addCountGuild(gid:string,id:string,by:bigint|number=1,actor?:string,reason?:string):Promise<bigint> {
  const store=remote();
  if (!store) return sqlite.addCountGuild(gid,id,by,actor,reason);
  return store.mutate(gid,s=>{
    const delta=toInteger(by), next=asBigInt(s.counts.get(id))+delta;
    s.counts.set(id,next.toString());
    s.logs.push({id:s.nextLogId++,at:Date.now(),actor:actor??null,target:id,reason:reason??null,delta:delta.toString()});
    return next;
  });
}
export async function setCountGuild(gid:string,id:string,value:bigint|number):Promise<bigint> {
  const store=remote();
  if (!store) return sqlite.setCountGuild(gid,id,value);
  return store.mutate(gid,s=>{
    const raw=toInteger(value),clamped=raw<0n?0n:raw;
    s.counts.set(id,clamped.toString());return clamped;
  });
}
export async function resetAllCounts(gid:string):Promise<void> {
  const store=remote();
  if (!store) return sqlite.resetAllCounts(gid);
  await store.mutate(gid,s=>{for(const id of s.counts.keys())s.counts.set(id,"0");});
}
export async function addImmuneId(gid:string,id:string):Promise<boolean> {
  const store=remote();if(!store)return sqlite.addImmuneId(gid,id);
  return store.mutate(gid,s=>{if(s.immune.has(id))return false;s.immune.add(id);return true;});
}
export async function removeImmuneId(gid:string,id:string):Promise<boolean> {
  const store=remote();return store?store.mutate(gid,s=>s.immune.delete(id)):sqlite.removeImmuneId(gid,id);
}
export function isImmune(gid:string,id:string):boolean {
  const store=remote();return store?store.get(gid).immune.has(id):sqlite.isImmune(gid,id);
}
export async function addIgnoredUserId(gid:string,id:string):Promise<boolean> {
  const store=remote();if(!store)return sqlite.addIgnoredUserId(gid,id);
  return store.mutate(gid,s=>{if(s.ignored.has(id))return false;s.ignored.add(id);return true;});
}
export async function removeIgnoredUserId(gid:string,id:string):Promise<boolean> {
  const store=remote();return store?store.mutate(gid,s=>s.ignored.delete(id)):sqlite.removeIgnoredUserId(gid,id);
}
export function isIgnoredUser(gid:string,id:string):boolean {
  const store=remote();return store?store.get(gid).ignored.has(id):sqlite.isIgnoredUser(gid,id);
}
export function getGuildDbInfo(gid:string):sqlite.GuildDbInfo {
  const store=remote();if(!store)return sqlite.getGuildDbInfo(gid);
  const s=store.get(gid);return {counts:s.counts.size,immune:s.immune.size,logs:s.logs.length,settings:s.settings.size,sizeBytes:Buffer.byteLength(JSON.stringify(canonicalGuild(s)))};
}
export function checkpointGuildDb(gid:string):void {
  if(remote())throw new Error("[data] WAL checkpoint is SQLite-only");
  sqlite.checkpointGuildDb(gid);
}
export function vacuumGuildDb(gid:string):void {
  if(remote())throw new Error("[data] VACUUM is SQLite-only");
  sqlite.vacuumGuildDb(gid);
}
export async function getMysqlBackupSnapshot(gid:string) {
  const store=remote();if(!store)throw new Error("[data] MySQL store not enabled");
  return store.verifiedSnapshot(gid);
}

function readLocalSetting(context:sqlite.GuildDbContext,key:string):string|null {
  if(context.settingsCache.has(key))return context.settingsCache.get(key)??null;
  const row=context.statements.selectSetting.get(key) as {value:string}|undefined;
  const value=row?.value??null;context.settingsCache.set(key,value);return value;
}
export function getRawGuildSetting(gid:string,key:string):string|null {
  const store=remote();return store?store.get(gid).settings.get(key)??null:readLocalSetting(sqlite.getGuildDbContext(gid),key);
}
function applyLocalSetting(context:sqlite.GuildDbContext,key:string,value:string|null):void {
  if(value===null)context.statements.deleteSetting.run(key);
  else context.statements.upsertSetting.run(key,value);
}
export async function setRawGuildSettings(gid:string,changes:ReadonlyArray<readonly [string,string|null]>):Promise<void> {
  const store=remote();
  if(store) {await store.mutate(gid,s=>{for(const [key,value] of changes){if(value===null)s.settings.delete(key);else s.settings.set(key,value);}});return;}
  const context=sqlite.getGuildDbContext(gid);
  context.db.transaction(()=>{for(const [key,value] of changes)applyLocalSetting(context,key,value);})();
  for(const [key,value] of changes)context.settingsCache.set(key,value);
}
export async function updateRawGuildSetting<T>(gid:string,key:string,edit:(current:string|null)=>{value:string|null,result:T}):Promise<T> {
  const store=remote();
  if(store) return store.mutate(gid,s=>{
    const next=edit(s.settings.get(key)??null);
    if(next.value===null)s.settings.delete(key);else s.settings.set(key,next.value);
    return next.result;
  });
  const context=sqlite.getGuildDbContext(gid);
  const next=context.db.transaction(()=>{
    const change=edit(readLocalSetting(context,key));applyLocalSetting(context,key,change.value);return change;
  })();
  context.settingsCache.set(key,next.value);
  return next.result;
}
