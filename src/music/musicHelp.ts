import { MUSIC_TEXT_COMMAND } from "../constants/commands";
import { ALLOWED_EXTENSIONS_LABEL, PREFIX } from "./misc/constants";

export function buildMusicHelpMessage(): string {
  return (
    "🎵 音楽コマンド一覧:\n" +
    `\`${PREFIX}${MUSIC_TEXT_COMMAND.play} <URL / Spotify URI / キーワード>\` - 曲を再生・キューに追加\n` +
    "キーワード検索は YouTube Music / YouTube / SoundCloud / Bandcamp の候補を順に探します\n" +
    "検索先を固定したい場合は `ytm:` / `yt:` / `sc:` / `bc:` を先頭につけて検索できます\n" +
    "Audiostock の試聴プレビュー音源を検索したい場合は `as:` を先頭につけてください\n" +
    `\`${PREFIX}${MUSIC_TEXT_COMMAND.np}\` - 現在再生中の曲を表示\n` +
    `\`${PREFIX}${MUSIC_TEXT_COMMAND.skip}\` (${PREFIX}${MUSIC_TEXT_COMMAND.skipAlias}) - 曲をスキップ\n` +
    `\`${PREFIX}${MUSIC_TEXT_COMMAND.stop}\` - 再生を停止し、VCから退出\n` +
    `\`${PREFIX}${MUSIC_TEXT_COMMAND.queue}\` - 再生中・キュー中の曲一覧を表示\n` +
    `\`${PREFIX}${MUSIC_TEXT_COMMAND.repeat} [on|off|status]\` - 1曲リピートを切り替え／状態を確認\n` +
    `\`${PREFIX}${MUSIC_TEXT_COMMAND.upload} [表示名]\` - 音楽ファイルをアップロードして再生（対応形式: ${ALLOWED_EXTENSIONS_LABEL}）\n` +
    `Spotify の公開 track / album / playlist URL と \`spotify:track:...\` 形式に対応\n` +
    "Lavalink 側で有効な直URLにも対応します（例: YouTube / ニコニコ / SoundCloud / Bandcamp / Vimeo / Twitch / HTTP音声）\n" +
    "未対応URLは yt-dlp フォールバックで取り込み再生を試みます（例: TikTok / Bilibili / X / Instagram / Dailymotion など）\n" +
    `\`${PREFIX}${MUSIC_TEXT_COMMAND.ng} <サブコマンド>\` - 音楽NGワード管理コマンド（管理者のみ）\n` +
    `（例: \`${PREFIX}${MUSIC_TEXT_COMMAND.ng} add <ワード>\` / \`${PREFIX}${MUSIC_TEXT_COMMAND.ng} remove <ワード>\` / \`${PREFIX}${MUSIC_TEXT_COMMAND.ng} list\` / \`${PREFIX}${MUSIC_TEXT_COMMAND.ng} clear\`）\n` +
    `\`${PREFIX}${MUSIC_TEXT_COMMAND.manage} <ユーザー> [内容]\` - ユーザー別の管理内容を保存/確認（管理者のみ）\n` +
    `\`${PREFIX}${MUSIC_TEXT_COMMAND.limit} [set <分>|reset]\` (${PREFIX}${MUSIC_TEXT_COMMAND.limitAlias}) - サーバー別の最大再生時間を表示/変更（変更は管理者のみ）\n` +
    `\`${PREFIX}${MUSIC_TEXT_COMMAND.disable}\` (${PREFIX}${MUSIC_TEXT_COMMAND.disableAlias}) - 音楽機能を無効化（管理者のみ）\n` +
    `\`${PREFIX}${MUSIC_TEXT_COMMAND.enable}\` (${PREFIX}${MUSIC_TEXT_COMMAND.enableAlias}) - 音楽機能を有効化（管理者のみ）\n` +
    `\`${PREFIX}${MUSIC_TEXT_COMMAND.volume} <1-100>\` - 音量を設定（現在再生中の曲の音量を変更）\n` +
    `\`${PREFIX}${MUSIC_TEXT_COMMAND.pause}\` - 一時停止/再開を切り替え`
  );
}
