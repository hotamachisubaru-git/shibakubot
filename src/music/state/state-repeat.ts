import { Player } from "lavalink-client";
import type { TrackEndEvent, TrackStuckEvent, TrackExceptionEvent } from "lavalink-client";
import { getMusicRepeat } from "../../data";
import type { PendingTrack } from "../misc/trackUtils";

const repeatTimers = new Map<string, NodeJS.Timeout>();
const REPEAT_REPLAY_DELAY_MS = 750;

export function clearRepeatTimer(guildId: string): void {
  const timer = repeatTimers.get(guildId);
  if (timer) {
    clearTimeout(timer);
    repeatTimers.delete(guildId);
  }
}

export function setRepeatTimer(guildId: string, timer: NodeJS.Timeout): void {
  clearRepeatTimer(guildId);
  repeatTimers.set(guildId, timer);
}

export async function applyMusicRepeatForPlayer(player: Player): Promise<void> {
  const repeatMode = getMusicRepeat(player.guildId) ? "track" : "off";
  if (player.repeatMode === repeatMode) {
    return;
  }
  await player.setRepeatMode(repeatMode);
}

export function syncMusicRepeatForPlayer(player: Player): void {
  void applyMusicRepeatForPlayer(player).catch((error) => {
    console.warn("[music] repeat sync error", error);
  });
}

function isFinishedTrackEndPayload(payload: TrackEndEvent | TrackStuckEvent | TrackExceptionEvent): payload is TrackEndEvent {
  return payload.type === "TrackEndEvent" && payload.reason === "finished";
}

export function replayMusicRepeatIfNeeded(
  player: Player,
  track: PendingTrack | null,
  payload: TrackEndEvent | TrackStuckEvent | TrackExceptionEvent,
): void {
  const { guildId } = player;
  clearRepeatTimer(guildId);
  syncMusicRepeatForPlayer(player);
  if (!track || player.queue.current !== track || !isFinishedTrackEndPayload(payload) || !getMusicRepeat(guildId)) {
    return;
  }

  const node = player.node;
  const isPending = (): boolean =>
    repeatTimers.get(guildId) === timer &&
    player.LavalinkManager.players.get(guildId) === player &&
    player.node === node && player.queue.current === track &&
    !player.paused && getMusicRepeat(guildId);

  const timer = setTimeout(() => {
    void retryIfIdle();
  }, REPEAT_REPLAY_DELAY_MS);
  setRepeatTimer(guildId, timer);

  async function retryIfIdle(): Promise<void> {
    try {
      if (!isPending()) return;
      // The SDK can still report playing after its automatic replay request failed.
      const remote = await node.fetchPlayer(guildId);
      if (!isPending() || !remote || !("guildId" in remote) || remote.track || remote.paused) return;
      await player.play({ noReplace: true });
    } catch (error) {
      console.warn("[music] repeat replay error", error);
    } finally {
      if (repeatTimers.get(guildId) === timer) repeatTimers.delete(guildId);
    }
  }
}
