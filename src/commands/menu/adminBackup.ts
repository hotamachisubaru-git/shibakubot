import { discordButtonRow } from "../../discord/ui-components";
import fs from "fs";
import path from "path";
import {
  ActionRowBuilder,
  ButtonStyle,
  type MessageComponentInteraction,
  StringSelectMenuBuilder,
} from "discord.js";
import type { MenuActionContext, MenuActionHandler } from "./context";
import { requireAdminOrDev, pickUnionValue, clearPanelComponents, createPanelCollector, bindPanelCleanup, bindPanelCollect, listBackupFiles, copyDbWithWal, formatTimestamp } from "./common";
import { BACKUP_ROOT, GUILD_DB_ROOT } from "../../constants/paths";
import { checkpointGuildDb, getStorageBackend, getMysqlBackupSnapshot } from "../../data";
import { exportGuildSqlite } from "../../data/guildSnapshotSqlite";

const BACKUP_ACTIONS = ["guild", "list"] as const;

const handleBackupAction: MenuActionHandler = async (context, button) => {
  if (button.customId !== "menu_backup") {
    return false;
  }

  if (
    !(await requireAdminOrDev(
      button,
      "バックアップ作業は管理者/開発者のみ利用できます。",
    ))
  ) {
    return true;
  }

  const rowAct = new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(
    new StringSelectMenuBuilder()
      .setCustomId("backup_act")
      .setPlaceholder("操作を選択")
      .addOptions(
        { label: "ギルドDBをバックアップ", value: "guild" },
        { label: "バックアップ一覧", value: "list" },
      ),
  );
  const rowExec = discordButtonRow(
    { customId: "backup_exec", label: "実行", style: ButtonStyle.Primary },
    { customId: "backup_cancel", label: "キャンセル", style: ButtonStyle.Secondary },
  );

  await button.reply({
    content: "バックアップ操作を選んでください。",
    components: [rowAct, rowExec],
    flags: "Ephemeral",
  });

  const panel = await button.fetchReply();
  let act: (typeof BACKUP_ACTIONS)[number] | null = null;
  const sub = createPanelCollector(button, panel);

  bindPanelCollect(sub, "backup", async (component) => {
    if (component.isStringSelectMenu() && component.customId === "backup_act") {
      act = pickUnionValue(component.values[0], BACKUP_ACTIONS);
      await component.deferUpdate();
      return;
    }

    if (component.isButton() && component.customId === "backup_cancel") {
      await component.update({
        content: "キャンセルしました。",
        components: [],
      });
      sub.stop("cancel");
      return;
    }

    if (component.isButton() && component.customId === "backup_exec") {
      if (!act) {
        await component.reply({
          content: "操作を選択してください。",
          flags: "Ephemeral",
        });
        return;
      }

      await component.deferUpdate();

      if (act === "guild") {
        await handleBackupGuild(component, context);
      }

      if (act === "list") {
        await handleBackupList(component, context);
      }

      await clearPanelComponents(panel, button);
      sub.stop("done");
    }
  });

  bindPanelCleanup(sub, panel, button);
  return true;
};

async function handleBackupGuild(
  component: MessageComponentInteraction,
  context: MenuActionContext,
): Promise<void> {
  if (getStorageBackend() === "mysql") {
    const stamp = formatTimestamp();
    const dest = path.join(BACKUP_ROOT, "guilds", context.gid, stamp + ".db");
    const snapshot = await getMysqlBackupSnapshot(context.gid);
    exportGuildSqlite(snapshot, dest);
    await component.followUp({ content: "MySQL の確認済みギルドスナップショットをSQLite形式で保存しました:\n- " + path.relative(process.cwd(), dest), flags: "Ephemeral" });
    return;
  }
  const src = path.join(GUILD_DB_ROOT, `${context.gid}.db`);
  if (!fs.existsSync(src)) {
    await component.followUp({
      content: "ギルドDBが見つかりません。",
      flags: "Ephemeral",
    });
    return;
  }

  checkpointGuildDb(context.gid);

  const stamp = formatTimestamp();
  const destDir = path.join(BACKUP_ROOT, "guilds", context.gid);
  const dest = path.join(destDir, `${stamp}.db`);
  const copied = copyDbWithWal(src, dest);
  const list = copied
    .map((entry) => `- ${path.relative(process.cwd(), entry)}`)
    .join("\n");
  await component.followUp({
    content: copied.length
      ? `バックアップを作成しました:\n${list}`
      : "バックアップに失敗しました。",
    flags: "Ephemeral",
  });
}

async function handleBackupList(
  component: MessageComponentInteraction,
  context: MenuActionContext,
): Promise<void> {
  const guildDir = path.join(BACKUP_ROOT, "guilds", context.gid);
  const guildList = listBackupFiles(guildDir, 10);
  const lines = [
    "ギルドDBバックアップ:",
    ...(guildList.length ? guildList.map((entry) => `- ${entry}`) : ["（なし）"]),
  ];

  await component.followUp({
    content: lines.join("\n"),
    flags: "Ephemeral",
  });
}

export { handleBackupAction };
