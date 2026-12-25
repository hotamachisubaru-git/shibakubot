import { applyTrackDisplayOverrides, applyTrackDurationOverride, markTrackAsRecoveredByYtDlp, type PendingTrack } from "../misc/trackUtils";
import type { HandlePlayOptions } from "./play";

const AUDIOSTOCK_PREVIEW_RE =
  /^https:\/\/cf-audiostock-public-files\.audiostock\.jp\/audio-sample-128kbps\/\d+/i;

export function isAudiostockPreviewUrl(url: string): boolean {
  return AUDIOSTOCK_PREVIEW_RE.test(url);
}

export function buildAudiostockPreviewTrack(query: string): PendingTrack {
  return {
    encoded: `audiostock_direct_${query}`,
    info: {
      identifier: query,
      title: "Audiostock Preview",
      author: "Audiostock",
      duration: 0,
      uri: query,
      sourceName: "http",
      isSeekable: true,
      isStream: false,
    },
    pluginInfo: {
      sourceName: "http",
      uri: query,
      url: query,
    },
    userData: {},
  } as unknown as PendingTrack;
}

export function applyTitleOverrides(
  track: PendingTrack,
  options: HandlePlayOptions | undefined,
): void {
  const titleFallback = options?.titleFallback?.trim();
  const trackTitle = track.info?.title?.trim();
  const isUnknownTitle =
    !trackTitle || trackTitle.toLowerCase() === "unknown title";
  if (titleFallback && (options?.forceTitle || isUnknownTitle)) {
    track.info.title = titleFallback;
  }
  if (options?.displayOverrides) {
    applyTrackDisplayOverrides(track, options.displayOverrides);
  }
  if (options?.durationOverrideMs !== undefined) {
    applyTrackDurationOverride(track, options.durationOverrideMs);
  }
  if (options?.markAsYtDlpRecoveredFromUrl) {
    markTrackAsRecoveredByYtDlp(track, options.markAsYtDlpRecoveredFromUrl);
  }
}
