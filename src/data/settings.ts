import { getRuntimeConfig } from "../config/runtime";
import { SETTING_KEYS } from "../constants/settings";
import { parseStoredSettingJson } from "./settingJson";
import { type CounterMap, getAllCounts, getImmuneList, parseSettingBoolean,
  getRawGuildSetting,setRawGuildSettings,updateRawGuildSetting } from "./store";

export type SbkRange = { min: number; max: number };
const runtimeConfig = getRuntimeConfig();
const SBK_MIN_DEFAULT = runtimeConfig.sbk.min;
const SBK_MAX_DEFAULT = runtimeConfig.sbk.max;
const MUSIC_MAX_TRACK_MINUTES_DEFAULT = runtimeConfig.music.maxTrackMinutes;
export const MUSIC_MAX_TRACK_MINUTES_MIN = 1;
export const MUSIC_MAX_TRACK_MINUTES_MAX = Math.floor(2_147_483_647 / 60_000);

export function getSetting(gid:string,key:string):string|null {return getRawGuildSetting(gid,key);}
export async function setSetting(gid:string,key:string,value:string|null):Promise<void> {await setRawGuildSettings(gid,[[key,value]]);}
export function getSbkRange(gid:string):SbkRange {
  let min=Number(getSetting(gid,SETTING_KEYS.sbkMin)??SBK_MIN_DEFAULT);
  let max=Number(getSetting(gid,SETTING_KEYS.sbkMax)??SBK_MAX_DEFAULT);
  if(!Number.isFinite(min)||min<1)min=SBK_MIN_DEFAULT;
  if(!Number.isFinite(max)||max<min)max=min;
  return {min:Math.floor(min),max:Math.floor(max)};
}
export async function setSbkRange(gid:string,min:number,max:number):Promise<SbkRange> {
  const normalizedMin=Number.isFinite(min)&&min>=1?Math.floor(min):SBK_MIN_DEFAULT;
  const normalizedMax=Math.max(normalizedMin,Number.isFinite(max)?Math.floor(max):normalizedMin);
  await setRawGuildSettings(gid,[[SETTING_KEYS.sbkMin,String(normalizedMin)],[SETTING_KEYS.sbkMax,String(normalizedMax)]]);
  return {min:normalizedMin,max:normalizedMax};
}
function normalizeMusicMaxTrackMinutes(value:unknown):number|null {
  const parsed=Number(value);
  if(!Number.isFinite(parsed))return null;
  const minutes=Math.floor(parsed);
  if(minutes<MUSIC_MAX_TRACK_MINUTES_MIN||minutes>MUSIC_MAX_TRACK_MINUTES_MAX)return null;
  return minutes;
}
export function getDefaultMusicMaxTrackMinutes(){return MUSIC_MAX_TRACK_MINUTES_DEFAULT;}
export function getMusicMaxTrackMinutesOverride(gid:string):number|null {
  const raw=getSetting(gid,SETTING_KEYS.musicMaxTrackMinutes);return raw===null?null:normalizeMusicMaxTrackMinutes(raw);
}
export function getMusicMaxTrackMinutes(gid:string):number{return getMusicMaxTrackMinutesOverride(gid)??MUSIC_MAX_TRACK_MINUTES_DEFAULT;}
export async function setMusicMaxTrackMinutes(gid:string,minutes:number):Promise<number> {
  const normalized=normalizeMusicMaxTrackMinutes(minutes)??MUSIC_MAX_TRACK_MINUTES_DEFAULT;
  await setSetting(gid,SETTING_KEYS.musicMaxTrackMinutes,String(normalized));return normalized;
}
export async function clearMusicMaxTrackMinutes(gid:string):Promise<void>{await setSetting(gid,SETTING_KEYS.musicMaxTrackMinutes,null);}
const normalizeNgWord=(word:string)=>word.trim().toLowerCase();
const normalizeWords=(words:string[])=>Array.from(new Set(words.map(normalizeNgWord).filter(word=>word.length>0))).sort();
function parseNgWords(raw:string|null,gid:string):string[] {
  if(raw===null)return [];
  const parsed=parseStoredSettingJson(raw,gid,SETTING_KEYS.musicNgWords);
  if(!Array.isArray(parsed)||!parsed.every(word=>typeof word==="string"))throw new Error("[data] Invalid stored musicNgWords: expected a string array");
  return normalizeWords(parsed);
}
export function getMusicNgWords(gid:string):string[]{return parseNgWords(getSetting(gid,SETTING_KEYS.musicNgWords),gid);}
export async function addMusicNgWord(gid:string,word:string):Promise<{added:boolean,list:string[]}> {
  return updateRawGuildSetting<{added:boolean,list:string[]}>(gid,SETTING_KEYS.musicNgWords,raw=>{
    const current=parseNgWords(raw,gid),normalized=normalizeNgWord(word);
    if(!normalized||current.includes(normalized))return {value:raw,result:{added:false,list:current}};
    const list=normalizeWords([...current,normalized]);return {value:JSON.stringify(list),result:{added:true,list}};
  });
}
export async function removeMusicNgWord(gid:string,word:string):Promise<{removed:boolean,list:string[]}> {
  return updateRawGuildSetting<{removed:boolean,list:string[]}>(gid,SETTING_KEYS.musicNgWords,raw=>{
    const current=parseNgWords(raw,gid),normalized=normalizeNgWord(word),list=current.filter(entry=>entry!==normalized);
    if(!normalized||list.length===current.length)return {value:raw,result:{removed:false,list:current}};
    return {value:JSON.stringify(list),result:{removed:true,list}};
  });
}
export async function clearMusicNgWords(gid:string):Promise<void>{await setSetting(gid,SETTING_KEYS.musicNgWords,JSON.stringify([]));}
export function getMusicEnabled(gid:string):boolean{return parseSettingBoolean(getSetting(gid,SETTING_KEYS.musicEnabled),true);}
export async function setMusicEnabled(gid:string,enabled:boolean):Promise<void>{await setSetting(gid,SETTING_KEYS.musicEnabled,enabled?"true":"false");}
export function getMusicRepeat(gid:string):boolean{return parseSettingBoolean(getSetting(gid,SETTING_KEYS.musicRepeat),false);}
export async function setMusicRepeat(gid:string,enabled:boolean):Promise<void>{await setSetting(gid,SETTING_KEYS.musicRepeat,enabled?"true":"false");}
export function getMaintenanceEnabled(gid:string):boolean{return parseSettingBoolean(getSetting(gid,SETTING_KEYS.maintenanceEnabled),false);}
export async function setMaintenanceEnabled(gid:string,enabled:boolean):Promise<void>{await setSetting(gid,SETTING_KEYS.maintenanceEnabled,enabled?"true":"false");}
export function loadGuildStore(gid:string):{counts:CounterMap,immune:string[],settings:{sbkMin:number,sbkMax:number}} {
  const {min,max}=getSbkRange(gid);return {counts:getAllCounts(gid),immune:getImmuneList(gid),settings:{sbkMin:min,sbkMax:max}};
}
