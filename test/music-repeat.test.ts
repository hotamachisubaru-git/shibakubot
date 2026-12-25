import { afterEach, beforeEach, describe, expect, jest, mock, spyOn, test } from "bun:test";
import type { Message } from "discord.js";
import { LavalinkManager, type LavalinkPlayer, type LavalinkTrack } from "lavalink-client";
import * as settings from "../src/data";
import { handleRepeatCommand } from "../src/music/misc/repeat";
import { handleSkip } from "../src/music/queue/queue-commands";
import * as state from "../src/music/state/state";

function track(name: string, length: number): LavalinkTrack {
  return {
    encoded: Buffer.from(name).toString("base64"),
    info: {
      identifier: name, title: name, author: "fixture", length,
      artworkUrl: null, uri: name, sourceName: "youtube",
      isSeekable: true, isStream: false, isrc: null,
    },
    pluginInfo: {},
  };
}

function playback(durationMs = 20) {
  const readRepeat = spyOn(settings, "getMusicRepeat").mockReturnValue(true);
  const writeRepeat = spyOn(settings, "setMusicRepeat").mockImplementation(async (_guildId, enabled) => {
    readRepeat.mockReturnValue(enabled);
  });
  const readLimit = spyOn(settings, "getMusicMaxTrackMinutes").mockReturnValue(10);
  const manager = new LavalinkManager({
    nodes: [{ id: "offline", host: "127.0.0.1", port: 2333, authorization: "unused" }],
    client: { id: "123456789012345678" },
    sendToShard: () => {},
    autoSkip: true,
    catchLifeCycleRejections: true,
  });
  state.hookManagerAutoStopOnce(manager);
  const node = manager.nodeManager.nodes.get("offline")!;
  const player = manager.createPlayer({ guildId: "repeat-test", voiceChannelId: "vc", node });
  const idle: LavalinkPlayer = {
    guildId: player.guildId, volume: 100, paused: false, filters: {},
    voice: { token: "", endpoint: "", sessionId: "" },
    state: { time: 0, position: 0, connected: true, ping: 0 },
  };
  const updates = spyOn(node, "updatePlayer").mockResolvedValue(idle);
  const fetchPlayer = spyOn(node, "fetchPlayer").mockResolvedValue(idle);
  const a = track("A", durationMs);
  const b = track("B", 20);
  player.queue.current = manager.utils.buildTrack(a, null);
  player.queue.tracks.push(manager.utils.buildTrack(b, null));
  const reply = mock(async (_text: string) => {});
  const message = {
    guildId: player.guildId,
    member: { voice: { channelId: player.voiceChannelId } },
    client: { lavalink: manager },
    reply,
  } as unknown as Message;

  return {
    player, message, a, b, reply, readRepeat, writeRepeat, updates, fetchPlayer, idle,
    async start(song: LavalinkTrack) {
      await node["trackStart"](player, player.queue.current, {
        op: "event", type: "TrackStartEvent", guildId: player.guildId, track: song,
      });
    },
    async end(song: LavalinkTrack, reason: "finished" | "stopped") {
      await node["trackEnd"](player, player.queue.current, {
        op: "event", type: "TrackEndEvent", guildId: player.guildId, track: song, reason,
      });
    },
    [Symbol.dispose]() {
      manager.emit("playerDestroy", player);
      readLimit.mockRestore();
      writeRepeat.mockRestore();
      readRepeat.mockRestore();
    },
  };
}

test("a delayed end event for a short song keeps the waiting queue and repeats the song", async () => {
  using session = playback();
  await session.start(session.a);
  await Bun.sleep(50); // A is only 20 ms long. The node has not reported its natural end yet.
  expect(session.updates).not.toHaveBeenCalled();
  expect(session.player.queue.tracks.map(song => song.info.identifier)).toEqual(["B"]);

  await session.end(session.a, "finished");
  expect(session.player.queue.current?.info.identifier).toBe("A");
  expect(session.player.queue.tracks.map(song => song.info.identifier)).toEqual(["B"]);
  expect(session.updates.mock.calls.map(([update]) => update.playerOptions.track?.encoded))
    .toEqual([session.a.encoded]);
});

test("skip advances from A to B while repeat stays on for B", async () => {
  using session = playback();
  await session.start(session.a);
  await handleSkip(session.message);
  await session.end(session.a, "stopped");
  expect(session.player.queue.current?.info.identifier).toBe("B");
  await session.start(session.b);
  await session.end(session.b, "finished");
  expect(session.updates.mock.calls.map(([update]) => update.playerOptions.track?.encoded))
    .toEqual([null, session.b.encoded, session.b.encoded]);
});

test.each([0, 700_000])("the server limit skips only the current song for duration %p", async duration => {
  using session = playback(duration);
  await session.start(session.a);
  // The ten-minute playback limit is five milliseconds away.
  state.refreshAutoStopForPlayer(session.player, 600_000 - 5);
  await Bun.sleep(30);
  expect(session.updates.mock.calls.map(([update]) => update.playerOptions.track?.encoded))
    .toEqual([null]);
  expect(session.player.queue.tracks.map(song => song.info.identifier)).toEqual(["B"]);
  await session.end(session.a, "stopped");
  expect(session.player.queue.current?.info.identifier).toBe("B");
  expect(session.player.repeatMode).toBe("track");
});

test.each([true, false])("repeat status is read-only when enabled=%p", async enabled => {
  using session = playback();
  session.readRepeat.mockReturnValue(enabled);
  using refresh = spyOn(state, "refreshAutoStopForPlayer");
  for (const arg of ["status", "show", "list"]) {
    await handleRepeatCommand(session.message, [arg]);
  }
  expect(session.writeRepeat).not.toHaveBeenCalled();
  expect(refresh).not.toHaveBeenCalled();
  expect(session.reply).toHaveBeenCalledTimes(3);
  for (const [text] of session.reply.mock.calls) {
    expect(text).toMatch(enabled ? /有効|オン|\bON\b/i : /無効|オフ|\bOFF\b/i);
    expect(text).not.toContain("しました");
  }
});

describe("repeat recovery after a missing track start", () => {
  beforeEach(() => { jest.useFakeTimers(); });
  afterEach(() => { jest.useRealTimers(); });

  test("a rejected automatic replay gets one retry when the node reports idle", async () => {
    using session = playback();
    await session.start(session.a);
    session.updates.mockRejectedValueOnce(new Error("offline transport failure"));
    await session.end(session.a, "finished");
    await jest.advanceTimersByTime(1_000);
    expect(session.fetchPlayer).toHaveBeenCalledTimes(1);
    expect(session.updates.mock.calls.map(([update]) => [update.playerOptions.track?.encoded, update.noReplace]))
      .toEqual([[session.a.encoded, true], [session.a.encoded, true]]);
    await jest.advanceTimersByTime(10_000);
    expect(session.fetchPlayer).toHaveBeenCalledTimes(1);
    expect(session.updates).toHaveBeenCalledTimes(2);
    expect(session.player.queue.tracks.map(song => song.info.identifier)).toEqual(["B"]);
  });

  test("a delayed start notification leaves the song already playing on the node alone", async () => {
    using session = playback();
    session.fetchPlayer.mockResolvedValue({ ...session.idle, track: session.a });
    await session.start(session.a);
    await session.end(session.a, "finished");
    await jest.advanceTimersByTime(1_000);
    expect(session.fetchPlayer).toHaveBeenCalledTimes(1);
    expect(session.updates).toHaveBeenCalledTimes(1);
  });

  test("repeat off cancels a scheduled retry and lets the following natural end advance", async () => {
    using session = playback();
    await session.start(session.a);
    await session.end(session.a, "finished");
    await handleRepeatCommand(session.message, ["off"]);
    expect(session.player.repeatMode).toBe("off");
    await jest.advanceTimersByTime(1_000);
    expect(session.fetchPlayer).not.toHaveBeenCalled();
    await session.start(session.a);
    await session.end(session.a, "finished");
    expect(session.player.queue.current?.info.identifier).toBe("B");
    expect(session.updates.mock.calls.map(([update]) => update.playerOptions.track?.encoded))
      .toEqual([session.a.encoded, session.b.encoded]);
  });

  test("skipping the last track as it finishes cannot restart it", async () => {
    using session = playback();
    await session.player.queue.splice(0, 1);
    await session.start(session.a);
    await handleSkip(session.message);
    await session.end(session.a, "finished");
    await jest.advanceTimersByTime(1_000);
    expect(session.fetchPlayer).not.toHaveBeenCalled();
    expect(session.player.queue.current).toBeNull();
    expect(session.player.queue.tracks).toHaveLength(0);
    expect(session.updates.mock.calls.map(([update]) => update.playerOptions.track?.encoded))
      .toEqual([null]);
  });

  test.each(["skip", "off"])("a late idle reply cannot restart A after %s", async action => {
    using session = playback();
    let release!: (player: LavalinkPlayer) => void;
    session.fetchPlayer.mockReturnValueOnce(new Promise(resolve => { release = resolve; }));
    await session.start(session.a);
    await session.end(session.a, "finished");
    await jest.advanceTimersByTime(1_000);
    expect(session.fetchPlayer).toHaveBeenCalledTimes(1);
    if (action === "skip") await handleSkip(session.message);
    else await handleRepeatCommand(session.message, ["off"]);
    const requestsAfterCommand = session.updates.mock.calls.length;
    release(session.idle);
    await Promise.resolve();
    expect(session.updates).toHaveBeenCalledTimes(requestsAfterCommand);
    expect(session.player.queue.tracks.map(song => song.info.identifier)).toEqual(["B"]);
  });
});
