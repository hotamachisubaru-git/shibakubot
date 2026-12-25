import { Message } from "discord.js";
import { PREFIX } from "./constants";
import { getLavalink } from "./trackUtils";
import {
  applyMusicRepeatForPlayer,
  clearRepeatTimer,
} from "../state/state";
import { getMusicRepeat, setMusicRepeat } from "../../data";
import { MUSIC_TEXT_COMMAND } from "../../constants/commands";
import { requireSameMusicVoiceChannel } from "./music-permissions";

function isRepeatStatusArg(arg: string | undefined): boolean {
  return ["status", "show", "list"].includes(arg?.toLowerCase() ?? "");
}

// ---------------------------------------------------------------------------
// parseRepeatEnabledArg
// ---------------------------------------------------------------------------

export function parseRepeatEnabledArg(
  currentEnabled: boolean,
  arg: string | undefined,
): boolean | null {
  const normalized = arg?.toLowerCase();
  if (!normalized || normalized === "toggle") {
    return !currentEnabled;
  }
  if (["on", "enable", "enabled", "true", "1"].includes(normalized)) {
    return true;
  }
  if (["off", "disable", "disabled", "false", "0"].includes(normalized)) {
    return false;
  }
  if (isRepeatStatusArg(normalized)) {
    return currentEnabled;
  }
  return null;
}

// ---------------------------------------------------------------------------
// handleRepeatCommand
// ---------------------------------------------------------------------------

export async function handleRepeatCommand(
  message: Message,
  args: string[],
): Promise<void> {
  const guildId = message.guildId;
  if (!guildId) {
    await message.reply("⚠️ サーバー内でのみ使用できます。");
    return;
  }

  const player = getLavalink(message)?.players.get(guildId);
  if (
    player &&
    !(await requireSameMusicVoiceChannel(message, player.voiceChannelId))
  ) {
    return;
  }

  const currentEnabled = getMusicRepeat(guildId);
  if (isRepeatStatusArg(args[0])) {
    await message.reply(currentEnabled
      ? "🔁 1曲リピートは現在有効です。"
      : "➡️ 1曲リピートは現在無効です。");
    return;
  }
  const nextEnabled = parseRepeatEnabledArg(currentEnabled, args[0]);
  if (nextEnabled === null) {
    await message.reply(
      `⚠️ 使い方: \`${PREFIX}${MUSIC_TEXT_COMMAND.repeat} [on|off|status]\``,
    );
    return;
  }

  await setMusicRepeat(guildId, nextEnabled);
  if (!nextEnabled) {
    clearRepeatTimer(guildId);
  }

  let syncFailed = false;
  if (player) {
    try {
      await applyMusicRepeatForPlayer(player);
    } catch (error) {
      syncFailed = true;
      console.warn("[music] repeat command sync error", error);
    }
  }

  await message.reply(
    (nextEnabled
      ? "🔁 1曲リピートを有効化しました。"
      : "➡️ 1曲リピートを無効化しました。") +
      (syncFailed
        ? "\n⚠️ 再生中プレイヤーへの即時反映に失敗しました。次の再生開始時に再同期します。"
        : ""),
  );
}
