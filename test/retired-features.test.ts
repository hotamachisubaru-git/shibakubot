import { expect, test } from "bun:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { once } from "node:events";
import { MENU_PAGE_DEFINITIONS } from "../src/commands/menu/menuPageDefs";
import { buildMenuHelpEmbed } from "../src/commands/menu/buildMenu";
import * as commands from "../src/constants/commands";
import { startFileServer } from "../src/fileserver/fileServer";

test("retired features disappear from menus and commands without altering the existing slash or music commands", () => {
  expect(Object.values(commands.SLASH_COMMAND)).toEqual(["sbk","check","immune","ignore","reset","menu"]);
  expect(commands.MUSIC_TEXT_COMMAND.play).toBe("play");
  expect(commands.MUSIC_TEXT_COMMAND.repeat).toBe("repeat");
  expect(MENU_PAGE_DEFINITIONS.map(p=>p.navLabel)).toEqual(["基本","管理設定","ログ/保守","イベント"]);
  expect(JSON.stringify(buildMenuHelpEmbed(1,100).toJSON())).not.toMatch(/メダル|VIP|TYPE-S/);
  expect("TEXT_COMMAND" in commands).toBe(false);
});
test("retired endpoints are inaccessible and normal uploads still work", async () => {
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),"shibaku-retired-"));
  fs.mkdirSync(path.join(dir,"TYPE-S"));
  fs.writeFileSync(path.join(dir,"TYPE-S","dummy.txt"),"private fixture");
  fs.writeFileSync(path.join(dir,"TYPE-S_backup.zip"),"private fixture");
  fs.writeFileSync(path.join(dir,"fixture.txt"),"ordinary fixture");
  const server=startFileServer({uploadDir:dir,host:"127.0.0.1",port:0});
  try {
    if (!server.listening) await once(server,"listening");
    const address=server.address();
    if (!address || typeof address === "string") throw new Error("no listening port");
    const base="http://127.0.0.1:"+address.port;
    for (const url of ["/","/arcade/type-s/","/api/next-game","/uploads/TYPE-S/dummy.txt","/uploads/TYPE-S_backup.zip","/uploads/%54YPE-S/dummy.txt"]) {
      expect((await fetch(base+url)).status).toBe(404);
    }
    expect((await fetch(base+"/api/type-s-step",{method:"POST",body:"{}"})).status).toBe(404);
    expect(await (await fetch(base+"/uploads/fixture.txt")).text()).toBe("ordinary fixture");
  } finally {
    await new Promise<void>((resolve,reject)=>server.close(error=>error?reject(error):resolve()));
    fs.rmSync(dir,{recursive:true,force:true});
  }
});
