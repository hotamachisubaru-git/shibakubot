import type { Player } from "lavalink-client";
import { getGuildMusicPlaybackLimit } from "../misc/limits";
import { getTrackDurationMs } from "../misc/trackUtils";
import { hookManagerAutoStopOnce } from "./state-hook";

const autoStopTimers = new Map<string, NodeJS.Timeout>();
const MAX_TIMEOUT_MS = 2_147_483_647;

export function clearAutoStop(guildId: string): void {
  const timer = autoStopTimers.get(guildId);
  if (timer) clearTimeout(timer);
  autoStopTimers.delete(guildId);
}

export function refreshAutoStopForPlayer(player: Player, positionMs = player.position): void {
  const { guildId } = player;
  clearAutoStop(guildId);
  const track = player.queue.current;
  if (!track || !player.playing || player.paused) return;

  const { maxTrackMs } = getGuildMusicPlaybackLimit(guildId);
  const durationMs = getTrackDurationMs(track);
  // Within the limit, Lavalink's natural end drives both repeat and queue advance.
  if (durationMs > 0 && durationMs <= maxTrackMs) return;

  const remainingMs = maxTrackMs - Math.max(0, positionMs);
  const timeoutMs = Math.min(Math.max(1, Math.ceil(remainingMs)), MAX_TIMEOUT_MS);
  const timeout = setTimeout(() => {
    autoStopTimers.delete(guildId);
    if (player.queue.current !== track || !player.playing || player.paused) return;
    void player.skip(0, false).catch((error) => {
      console.warn("[music] auto-stop failed", { guildId }, error);
    });
  }, timeoutMs);
  autoStopTimers.set(guildId, timeout);
}

export { hookManagerAutoStopOnce };
