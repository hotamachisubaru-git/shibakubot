import { SETTING_KEYS } from "../constants/settings";
import { getSetting } from "./settings";
import { updateRawGuildSetting } from "./store";
import { parseStoredSettingJson } from "./settingJson";

export const MANAGED_USER_CONTENT_MAX_LENGTH = 1000;
export type ManagedUserEntry = Readonly<{userId:string;content:string}>;
function parseManagedUsers(raw:string|null,gid:string):Record<string,string> {
  if(raw===null)return {};
  const parsed=parseStoredSettingJson(raw,gid,SETTING_KEYS.managedUsers);
  if(!parsed||typeof parsed!=="object"||Array.isArray(parsed))throw new Error("[data] Invalid stored managedUsers: expected an object");
  const entries:Record<string,string>={};
  for(const [userId,content] of Object.entries(parsed)){
    if(!/^\d{17,20}$/.test(userId)||typeof content!=="string")throw new Error("[data] Invalid stored managedUsers entry");
    const trimmed=content.trim();if(trimmed)entries[userId]=trimmed;
  }
  return entries;
}
function serialize(entries:Record<string,string>){return JSON.stringify(Object.fromEntries(Object.entries(entries).sort(([a],[b])=>a.localeCompare(b))));}
export function getManagedUserContent(gid:string,userId:string):string|null {
  return parseManagedUsers(getSetting(gid,SETTING_KEYS.managedUsers),gid)[userId]??null;
}
export async function setManagedUserContent(gid:string,userId:string,content:string):Promise<string> {
  const normalized=content.trim();
  return updateRawGuildSetting(gid,SETTING_KEYS.managedUsers,raw=>{
    const entries=parseManagedUsers(raw,gid);entries[userId]=normalized;return {value:serialize(entries),result:normalized};
  });
}
export async function clearManagedUserContent(gid:string,userId:string):Promise<boolean> {
  return updateRawGuildSetting(gid,SETTING_KEYS.managedUsers,raw=>{
    const entries=parseManagedUsers(raw,gid);if(!(userId in entries))return {value:raw,result:false};
    delete entries[userId];return {value:serialize(entries),result:true};
  });
}
export function listManagedUserEntries(gid:string):ManagedUserEntry[] {
  return Object.entries(parseManagedUsers(getSetting(gid,SETTING_KEYS.managedUsers),gid)).map(([userId,content])=>({userId,content}));
}
