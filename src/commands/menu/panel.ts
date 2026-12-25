// src/commands/menu/panel.ts
import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  MessageComponentInteraction,
  ModalBuilder,
  ModalSubmitInteraction,
} from "discord.js";
import { hasAdminOrDevPermission } from "../../utils/permissions";
import { isDeletedDiscordMessage, isDiscordCollectorTimeout } from "../../utils/discordErrors";
import { OWNER_IDS } from "./menuPageDefs";

export type PanelMessage = Awaited<ReturnType<MessageComponentInteraction["fetchReply"]>>;

// Ephemeral responses are edited using the interaction's webhook, not a
// regular channel message endpoint. "owner" is the interaction that replied.
type PanelOwner = Pick<MessageComponentInteraction, "editReply">;

export async function clearPanelComponents(
  panel: PanelMessage,
  owner: PanelOwner,
): Promise<void> {
  try {
    await owner.editReply({ components: [] });
  } catch (error) {
    if (isDeletedDiscordMessage(error)) return;
    console.warn("[menu] failed to clear panel components", {
      guildId: panel.guildId, messageId: panel.id,
    }, error);
  }
}

export function disabledCopyOfRows(rows: ActionRowBuilder<ButtonBuilder>[]) {
  return rows.map((r) => {
    const cloned = new ActionRowBuilder<ButtonBuilder>();
    const comps = r.components.map((c) =>
      ButtonBuilder.from(c).setDisabled(true),
    );
    cloned.addComponents(comps);
    return cloned;
  });
}

export function createPanelCollector(
  interaction: MessageComponentInteraction,
  panel: PanelMessage,
  time = 120_000,
) {
  const channel = interaction.channel;
  if (!channel) throw new Error("message component channel is unavailable");
  return channel.createMessageComponentCollector({
    time,
    filter: (i) => i.user.id === interaction.user.id && i.message.id === panel.id,
  });
}

export function bindPanelCleanup(
  collector: ReturnType<typeof createPanelCollector>,
  panel: PanelMessage,
  owner: PanelOwner,
) {
  collector.on("end", async () => {
    await clearPanelComponents(panel, owner);
  });
}

type ComponentCollectorLike<T extends MessageComponentInteraction> = Readonly<{
  on: (event: "collect", listener: (component: T) => void) => unknown;
}>;

async function respondToPanelError(
  component: MessageComponentInteraction,
): Promise<void> {
  const payload = {
    content: "⚠️ 操作中にエラーが発生しました。もう一度お試しください。",
    flags: "Ephemeral" as const,
  };
  try {
    if (component.deferred || component.replied) {
      await component.followUp(payload);
    } else {
      await component.reply(payload);
    }
  } catch (responseError) {
    console.warn(
      "[menu] failed to send component error response",
      { guildId: component.guildId, userId: component.user.id },
      responseError,
    );
  }
}

export function bindPanelCollect<T extends MessageComponentInteraction>(
  collector: ComponentCollectorLike<T>,
  operation: string,
  handler: (component: T) => Promise<void>,
): void {
  collector.on("collect", (component) => {
    void handler(component).catch(async (error: unknown) => {
      console.error(
        "[menu] component action failed",
        {
          operation,
          guildId: component.guildId,
          userId: component.user.id,
        },
        error,
      );
      await respondToPanelError(component);
    });
  });
}

export async function requireAdminOrDev(
  i: MessageComponentInteraction,
  message = "この操作は管理者/開発者のみ利用できます。",
): Promise<boolean> {
  if (!hasAdminOrDevPermission(i, OWNER_IDS)) {
    await i.reply({ content: `⚠️ ${message}`, flags: "Ephemeral" });
    return false;
  }
  return true;
}

export async function showModalAndAwait(
  interactor: MessageComponentInteraction,
  modal: ModalBuilder,
  time = 60_000,
): Promise<ModalSubmitInteraction | null> {
  await interactor.showModal(modal);
  return interactor
    .awaitModalSubmit({
      time,
      filter: (m: ModalSubmitInteraction) => m.user.id === interactor.user.id,
    })
    .catch((error: unknown) => {
      if (isDiscordCollectorTimeout(error)) return null;
      throw error;
    });
}
