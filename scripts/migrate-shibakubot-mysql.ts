// Exact migration of five runtime guild tables; no writes to the SQLite source.
import path from "node:path";
import fs from "node:fs";
import { inspectStoppedSnapshot } from "../src/data/guildSnapshotSqlite";
import { createMySqlDatabase, ensureEmptyAndImport, readSnapshots, snapshotHash } from "../src/data/mysqlGuildStore";

async function main(){
  const args=process.argv.slice(2);
  const mode=args[0];
  const readArg=(key:string)=>{const i=args.indexOf(key);return i>=0?args[i+1]:undefined;};
  if(!["--plan","--apply","--verify"].includes(mode))throw new Error("Usage: --plan|--apply|--verify --source <absolute standalone snapshot directory> [--expected-archive-hash <sha256>] [--report <new absolute JSON path>]");
  const root=readArg("--source");
  if(!root||!path.isAbsolute(root))throw new Error("--source must be absolute");
  const real=fs.realpathSync(root);
  const live=path.resolve(process.cwd(),"data","guilds");
  if(real.toLowerCase()===live.toLowerCase()||real.replaceAll("\\","/").toLowerCase()==="d:/shibakubot-bun/data/guilds")throw new Error("Refusing live source; use a new final standalone SQLite backup after Bot stop");
  const {snapshots,report}=inspectStoppedSnapshot(real);
  if(!report.guildCount)throw new Error("No guild sources");
  const reportPath=readArg("--report");
  if(reportPath){
    if(!path.isAbsolute(reportPath))throw new Error("Report path must be absolute");
    fs.writeFileSync(reportPath,JSON.stringify(report,null,2)+"\n",{flag:"wx",mode:0o600});
  }
  // Only counts and digests, not player IDs, settings values, or message text.
  console.log(JSON.stringify({guildCount:report.guildCount,excluded:report.excluded,totals:report.totals,
    legacyTotals:report.legacyTotals,sourceArchiveHash:report.sourceArchiveHash,sourceHash:report.sourceHash},null,2));
  if(mode==="--plan")return;
  if(readArg("--expected-archive-hash")!==report.sourceArchiveHash)throw new Error("Archive hash mismatch; first run --plan on the final stopped backup");
  const db=createMySqlDatabase();
  try{
    if(mode==="--apply"){
      const digest=await ensureEmptyAndImport(db,snapshots);
      if(digest!==report.sourceHash)throw new Error("Migration verification mismatch");
      console.log("[migration] Committed and verified all retained tables. Preserve SQLite source archive and report.");
    }else{
      const same=await db.transaction(async query=>{
        const meta=(await query("SELECT source_hash,guild_count FROM sbk_import_meta WHERE id=1")).rows[0];
        const target=await readSnapshots(query);
        return !!meta&&meta.source_hash===report.sourceHash&&Number(meta.guild_count)===report.guildCount&&target.size===snapshots.size&&snapshotHash(target.values())===report.sourceHash;
      });
      if(!same)throw new Error("MySQL does not exactly match archive; no writes performed");
      console.log("[migration] Exact source/MySQL verification succeeded.");
    }
  }finally{await db.close();}
}
if(import.meta.main)void main().catch(error=>{
  // Do not print raw SQL driver messages, credentials or record values.
  const msg=error?.message;
  console.error(msg && /^(Usage:|--source|Report path|Refusing live|No guild|Archive hash|MySQL does|Migration verification|\[migration\]|\[data\] SHIBAKUBOT|\[data\] MySQL URL|\[data\] Unable to read)/.test(msg)?msg:"[migration] Failed or commit uncertain. Preserve both databases and verify before retrying.");
  process.exitCode=1;
});
