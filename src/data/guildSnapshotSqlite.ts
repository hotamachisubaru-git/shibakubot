import { Database } from "bun:sqlite";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { randomUUID,createHash } from "node:crypto";
import { emptyGuild, safeInteger, integerText, nullableText, keyText, isGuildId, snapshotHash, type GuildSnapshot, type Row } from "./mysqlGuildStore";

const retained = new Set(["counts","immune","ignored_users","settings","logs"]);
const qid=(v:string)=>'"'+v.replace(/"/g,'""')+'"';
function rows(db:Database,sql:string):Row[]{return db.query(sql).all() as Row[];}
function cols(db:Database,table:string):Set<string>{return new Set(rows(db,"PRAGMA table_info("+qid(table)+")").map(r=>String(r.name)));}
function requireColumns(actual:Set<string>,expected:string[]):void{
  if(actual.size!==expected.length||expected.some(col=>!actual.has(col)))throw new Error("[migration] Unsupported retained-table schema. Preserve source and inspect manually.");
}
export function readGuildFile(file:string,gid:string):{snapshot:GuildSnapshot,legacy:Record<string,number>}{
  const snapshot=emptyGuild(gid),legacy:Record<string,number>={};
  const db=new Database(file,{readonly:true,strict:true,safeIntegers:true});
  try{
    if(rows(db,"PRAGMA integrity_check").some(r=>r.integrity_check!=="ok"))throw new Error("[migration] SQLite integrity check failed");
    const tables=new Set(rows(db,"SELECT name FROM sqlite_master WHERE type='table'").map(r=>String(r.name)));
    if(tables.has("counts")){
      const actual=cols(db,"counts"), key=actual.has("userId")?"userId":actual.has("user")?"user":actual.has("username")?"username":"userId";
      requireColumns(actual,[key,"count"]);
      for(const r of rows(db,"SELECT "+qid(key)+" AS user_id, CAST(count AS TEXT) AS count_text FROM counts")){
        const id=keyText(r.user_id);if(snapshot.counts.has(id))throw new Error("[migration] Duplicate count key");
        snapshot.counts.set(id,integerText(r.count_text));
      }
    }
    for(const [table,after] of [["immune",snapshot.immune],["ignored_users",snapshot.ignored]] as const){
      if(!tables.has(table))continue; requireColumns(cols(db,table),["userId"]);
      for(const r of rows(db,"SELECT userId AS user_id FROM "+table)){const id=keyText(r.user_id);if(after.has(id))throw new Error("[migration] Duplicate user key");after.add(id);}
    }
    if(tables.has("settings")){
      requireColumns(cols(db,"settings"),["key","value"]);
      for(const r of rows(db,'SELECT "key" AS setting_key, "value" AS setting_value FROM settings')){
        const key=keyText(r.setting_key);if(snapshot.settings.has(key))throw new Error("[migration] Duplicate setting key");
        snapshot.settings.set(key,nullableText(r.setting_value));
      }
    }
    if(tables.has("logs")){
      requireColumns(cols(db,"logs"),["id","at","actor","target","reason","delta"]);
      for(const r of rows(db,"SELECT id,at,actor,target,reason,CAST(delta AS TEXT) AS delta_text FROM logs ORDER BY id")){
        const id=safeInteger(r.id);
        if(id<snapshot.nextLogId||id===Number.MAX_SAFE_INTEGER)throw new Error("[migration] Invalid/unsafe log ID");
        snapshot.logs.push({id,at:safeInteger(r.at),actor:r.actor===null?null:keyText(r.actor),target:keyText(r.target),reason:nullableText(r.reason),delta:integerText(r.delta_text)});
        snapshot.nextLogId=id+1;
      }
      if(tables.has("sqlite_sequence")){
        const row=db.query("SELECT seq FROM sqlite_sequence WHERE name='logs'").get() as Row|null;
        const seq=row?safeInteger(row.seq):0;
        if(seq<0||seq===Number.MAX_SAFE_INTEGER)throw new Error("[migration] Invalid/unsafe SQLite log sequence");
        snapshot.nextLogId=Math.max(snapshot.nextLogId,seq+1);
      }
    }
    // Preserve source file in its entirety. Unknown tables are counted only,
    // including private historical AI tables; no content is read or exported.
    for(const table of tables){
      if(retained.has(table)||table.startsWith("sqlite_"))continue;
      legacy[table]=safeInteger(rows(db,"SELECT COUNT(*) AS count FROM "+qid(table))[0].count);
    }
    return {snapshot,legacy};
  }finally{db.close();}
}

export function inspectStoppedSnapshot(root:string) {
  if(!path.isAbsolute(root))throw new Error("[migration] --source must be an absolute stopped-backup directory");
  const entries=fs.readdirSync(root,{withFileTypes:true});
  if(entries.some(e=>/\.db-(wal|journal)$/i.test(e.name)&&(!e.isFile()||fs.statSync(path.join(root,e.name)).size!==0)))throw new Error("[migration] Non-empty SQLite WAL/journal: use standalone final backups made after bot stop");
  const files=entries.filter(e=>e.isFile()&&e.name.endsWith(".db")).map(e=>e.name).sort();
  const excluded:string[]=[];
  const physical=files.map(name=>({name,sha256:createHash("sha256").update(fs.readFileSync(path.join(root,name))).digest("hex")}));
  const snapshots=new Map<string,GuildSnapshot>();
  const guilds:Array<{gid:string;counts:number;immune:number;ignored:number;settings:number;logs:number;legacy:Record<string,number>;hash:string}>=[];
  const totals={counts:0,immune:0,ignored:0,settings:0,logs:0},legacyTotals:Record<string,number>={};
  const readDir=fs.mkdtempSync(path.join(os.tmpdir(),"shibaku-snapshot-read-"));
  try{for(const file of files){
    const gid=file.slice(0,-3);
    if(!isGuildId(gid)){excluded.push(file);continue;}
    const copied=path.join(readDir,file);fs.copyFileSync(path.join(root,file),copied,fs.constants.COPYFILE_EXCL);
    if(createHash("sha256").update(fs.readFileSync(copied)).digest("hex")!==physical.find(x=>x.name===file)?.sha256)throw new Error("[migration] Source changed while copying");
    const {snapshot,legacy}=readGuildFile(copied,gid);
    snapshots.set(gid,snapshot);
    const counts={counts:snapshot.counts.size,immune:snapshot.immune.size,ignored:snapshot.ignored.size,settings:snapshot.settings.size,logs:snapshot.logs.length};
    for(const name of Object.keys(totals) as Array<keyof typeof totals>)totals[name]+=counts[name];
    for(const [name,count] of Object.entries(legacy))legacyTotals[name]=(legacyTotals[name]??0)+count;
    guilds.push({gid,...counts,legacy,hash:snapshotHash([snapshot])});
  }}finally{for(const file of fs.readdirSync(readDir))fs.unlinkSync(path.join(readDir,file));fs.rmdirSync(readDir);}
  // Verify bytes still match; migration must not race a live SQLite writer.
  for(const {name,sha256} of physical)if(createHash("sha256").update(fs.readFileSync(path.join(root,name))).digest("hex")!==sha256)
    throw new Error("[migration] Source changed during read");
  if(fs.readdirSync(root).some(name=>/\.db-(wal|journal)$/i.test(name)&&fs.statSync(path.join(root,name)).size!==0))throw new Error("[migration] Source WAL/journal changed during inspection");
  const sourceArchiveHash=createHash("sha256").update(JSON.stringify(physical)).digest("hex");
  return { snapshots,report:{guildCount:snapshots.size,excluded,totals,legacyTotals,guilds,physical,sourceArchiveHash,sourceHash:snapshotHash(snapshots.values())} };
}

// Compatible per-guild SQLite backup generated from a committed MySQL snapshot;
// no production local SQLite is read/written, and never overwrite a prior backup.
export function exportGuildSqlite(s:GuildSnapshot,destination:string):void{
  fs.mkdirSync(path.dirname(destination),{recursive:true});
  if(fs.existsSync(destination))throw new Error("[backup] destination already exists");
  const temporary=destination+"."+randomUUID()+".tmp";
  try{
    const db=new Database(temporary,{create:true,strict:true});
    try{
      db.exec("CREATE TABLE counts(userId TEXT PRIMARY KEY,count TEXT NOT NULL DEFAULT '0');"+
        "CREATE TABLE immune(userId TEXT PRIMARY KEY);"+
        "CREATE TABLE ignored_users(userId TEXT PRIMARY KEY);"+
        'CREATE TABLE settings("key" TEXT PRIMARY KEY,value TEXT);'+
        "CREATE TABLE logs(id INTEGER PRIMARY KEY AUTOINCREMENT,at INTEGER NOT NULL,actor TEXT,target TEXT NOT NULL,reason TEXT,delta TEXT NOT NULL);");
      db.transaction(()=>{
        const count=db.query("INSERT INTO counts VALUES (?,?)");
        for(const [id,value] of s.counts)count.run(id,value);
        for(const [table,ids] of [["immune",s.immune],["ignored_users",s.ignored]] as const){
          const insert=db.query("INSERT INTO "+table+" VALUES(?)");for(const id of ids)insert.run(id);
        }
        const setting=db.query("INSERT INTO settings VALUES(?,?)");for(const [key,value] of s.settings)setting.run(key,value);
        const log=db.query("INSERT INTO logs VALUES(?,?,?,?,?,?)");for(const l of s.logs)log.run(l.id,l.at,l.actor,l.target,l.reason,l.delta);
        db.query("DELETE FROM sqlite_sequence WHERE name='logs'").run();
        db.query("INSERT INTO sqlite_sequence(name,seq) VALUES('logs',?)").run(s.nextLogId-1);
      })();
    }finally{db.close();}
    if(snapshotHash([readGuildFile(temporary,s.gid).snapshot])!==snapshotHash([s]))throw new Error("[backup] backup verification mismatch");
    fs.copyFileSync(temporary,destination,fs.constants.COPYFILE_EXCL);
  }finally{if(fs.existsSync(temporary))fs.unlinkSync(temporary);}
}
