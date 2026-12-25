import {describe,expect,test} from "bun:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {emptyGuild,createMySqlDatabase,ensureEmptyAndImport,readSnapshots,snapshotHash,MysqlGuildStore,strictMysqlSettings,type MySqlDatabase} from "../src/data/mysqlGuildStore";
import {exportGuildSqlite,inspectStoppedSnapshot,readGuildFile} from "../src/data/guildSnapshotSqlite";
const gid="123456789012345678", gm="987654321098765432";
const fakeEnv={SHIBAKUBOT_MYSQL_URL:"mysql://shibakubot_pc2:fixture@127.0.0.1:33168/shibakubot",SHIBAKUBOT_MYSQL_TLS_CA_FILE:path.resolve("fixture-ca.pem")};
const fakeCa=()=>"-----BEGIN CERTIFICATE-----\nfixture";
function sample(){
 const s=emptyGuild(gid);
 s.counts.set("123456789012345678","900719925474099370086651");
 s.counts.set("Case","-123");s.counts.set("case ","3");
 s.immune.add("123456789012345678");s.ignored.add("345678901234567890");
 s.settings.set("日本語😀","value ");s.settings.set("nullable",null);
 s.logs.push({id:2,at:1700000000000,actor:null,target:"123456789012345678",reason:"試験😀",delta:"123456789000000000333"});
 s.nextLogId=12;
 return new Map([[gid,s],[gm,emptyGuild(gm)]]);
}
describe("offline migration safety",()=>{
 test("TLS configuration fail-closed",()=>{
  expect(strictMysqlSettings(fakeEnv,fakeCa).tls.rejectUnauthorized).toBe(true);
  for(const url of ["mysql://root:x@127.0.0.1/shibakubot","mysql://shibakubot_pc2:x@127.0.0.1/naobot20261207","mysql://shibakubot_pc2:x@127.0.0.1/shibakubot?tls=false"])
   expect(()=>strictMysqlSettings({...fakeEnv,SHIBAKUBOT_MYSQL_URL:url},fakeCa)).toThrow();
  expect(()=>strictMysqlSettings(fakeEnv,()=> "-----BEGIN PRIVATE KEY-----")).toThrow();
 });
 test("source and export preserve precision, nulls, deleted-row sequence, and reject live WAL",()=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),"sbk-fixture-"));
  const file=path.join(dir,gid+".db"),wal=file+"-wal";
  try{
   const source=sample().get(gid)!;
   exportGuildSqlite(source,file);
   expect(snapshotHash([readGuildFile(file,gid).snapshot])).toBe(snapshotHash([source]));
   expect(inspectStoppedSnapshot(dir).report.guildCount).toBe(1);
   expect(()=>exportGuildSqlite(source,file)).toThrow();
   fs.writeFileSync(wal,"active");
   expect(()=>inspectStoppedSnapshot(dir)).toThrow();
  }finally{for(const f of fs.readdirSync(dir))fs.unlinkSync(path.join(dir,f));fs.rmdirSync(dir);}
 });
});
const real=process.env.SBK_TEST_LOCAL_MYSQL==="1";
test.skipIf(!real)("real dedicated MySQL TLS and migration transaction/revision tests",async()=>{
 const env=process.env;
 const url=new URL(env.SHIBAKUBOT_MYSQL_URL??"");
 if(url.hostname!=="127.0.0.1"||url.port!=="33168"||url.pathname!=="/shibakubot")throw new Error("Refuse non-fixture database");
 const db=createMySqlDatabase(env);const source=sample();const expected=snapshotHash(source.values());
 try{
  const cipher=await db.transaction(async q=>(await q("SHOW SESSION STATUS LIKE 'Ssl_cipher'")).rows[0]);
  expect(String(cipher.Value??cipher.value)).not.toBe("");
  // Simulate a failed insert partway through transaction; metadata and rows must rollback.
  const failing:MySqlDatabase={
    close:async()=>{},
    transaction:fn=>db.transaction(q=>fn(async(sql,p)=>{
      if(sql.startsWith("INSERT INTO sbk_logs"))throw new Error("injected write failure");
      return q(sql,p);
    })),
  };
  await expect(ensureEmptyAndImport(failing,source)).rejects.toThrow("injected write failure");
  expect(await db.transaction(async q=> (await q("SELECT COUNT(*) AS total FROM sbk_import_meta")).rows[0].total)).toBe(0);
  expect(await ensureEmptyAndImport(db,source)).toBe(expected);
  expect(await db.transaction(async q=>snapshotHash((await readSnapshots(q)).values()))).toBe(expected);
  await expect(ensureEmptyAndImport(db,source)).rejects.toThrow();
  const a=await MysqlGuildStore.open(db);
  const b=await MysqlGuildStore.open(createMySqlDatabase(env));
  try{
   await Promise.all([a.mutate(gid,s=>{s.counts.set("parallel","1");}),a.mutate(gid,s=>{s.counts.set("parallel",(BigInt(s.counts.get("parallel")??"0")+1n).toString());})]);
   expect(a.get(gid).counts.get("parallel")).toBe("2");
   await expect(b.mutate(gid,s=>{s.counts.set("stale","invalid");})).rejects.toThrow();
   expect(()=>b.get(gid)).toThrow();
   const reopened=await MysqlGuildStore.open(createMySqlDatabase(env));
   try{expect(reopened.get(gid).counts.get("parallel")).toBe("2");expect(reopened.get(gid).counts.get("stale")).toBeUndefined();expect(reopened.get(gid).nextLogId).toBe(12);}
   finally{await reopened.close();}
  }finally{await b.close();await a.close();}
 }finally{await db.close().catch(()=>{});}
},30000);
