import { discordButtonRow } from "../../discord/ui-components";
import {
  ButtonStyle,
} from "discord.js";
import type { MessageComponentInteraction } from "discord.js";
import { createPanelCollector, bindPanelCleanup, bindPanelCollect, requireAdminOrDev, OWNER_IDS } from "./common";
import { hasAdminGuildOwnerOrDevPermission } from "../../utils/permissions";
import { getMaintenanceEnabled, setMaintenanceEnabled } from "../../data";

async function requireAdminGuildOwnerOrDev(
  interaction: MessageComponentInteraction,
  message: string,
): Promise<boolean> {
  if (!hasAdminGuildOwnerOrDevPermission(interaction, OWNER_IDS)) {
    await interaction.reply({
      content: `⚠️ ${message}`,
      flags: "Ephemeral",
    });
    return false;
  }
  return true;
}

export async function handleMaintenanceToggle(
  button: MessageComponentInteraction,
  gid: string,
): Promise<boolean> {
  if (!(await requireAdminGuildOwnerOrDev(
    button,
    "メンテナンス切替は管理者 / サーバーオーナー / 開発者のみ利用できます。",
  ))) {
    return true;
  }

  const enabled = getMaintenanceEnabled(gid);
  const row = discordButtonRow(
    { customId: "maintenance_on", label: "ON", style: ButtonStyle.Danger, disabled: enabled },
    { customId: "maintenance_off", label: "OFF", style: ButtonStyle.Success, disabled: !enabled },
    { customId: "maintenance_cancel", label: "キャンセル", style: ButtonStyle.Secondary },
  );

  await button.reply({
    content: `現在のメンテナンスモード: **${enabled ? "ON" : "OFF"}**`,
    components: [row],
    flags: "Ephemeral",
  });

  const panel = await button.fetchReply();
  const sub = createPanelCollector(button, panel);

  bindPanelCollect(sub, "maintenance", async (component) => {
    if (!component.isButton()) return;

    if (component.customId === "maintenance_cancel") {
      await component.update({
        content: "キャンセルしました。",
        components: [],
      });
      sub.stop("cancel");
      return;
    }

    if (
      component.customId !== "maintenance_on" &&
      component.customId !== "maintenance_off"
    ) {
      return;
    }

    const nextEnabled = component.customId === "maintenance_on";
    await setMaintenanceEnabled(gid, nextEnabled);
    await component.update({
      content: nextEnabled
        ? "✅ メンテナンスモードを有効化しました。"
        : "✅ メンテナンスモードを無効化しました。",
      components: [],
    });
    sub.stop("done");
  });

  bindPanelCleanup(sub, panel, button);
  return true;
}
