import assert from "node:assert/strict";
import { mock } from "bun:test";
import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ChatInputCommandInteraction,
  Client,
  EmbedBuilder,
  InteractionWebhook,
  MessageFlags,
  type MessageComponentInteraction,
} from "discord.js";

// Keep the complete test offline, including accidentally introduced fetches.
globalThis.fetch = async () => { throw new Error("Unexpected network request"); };
mock.module("../../src/commands/menu/menuPageDefs", () => ({ OWNER_IDS: new Set() }));
const panelHelpers = await import("../../src/commands/menu/panel");

const guildId = "1320588277677559808";
const channelId = "1515287768446795827";
const messageId = "1566720869705842752";
const applicationId = "1515300841119154246";
const userId = "111111111111111111";
const client = new Client({ intents: [] });
const patches: Array<{ route: string; body: any; auth: unknown }> = [];
const warnings: unknown[][] = [];
console.warn = (...args) => { warnings.push(args); };
let restError: unknown;
let channelEdits = 0;
client.rest.patch = async (route, options) => {
  patches.push({ route, body: options?.body, auth: options?.auth });
  if (restError) throw restError;
  return {
    id: messageId,
    channel_id: channelId,
    guild_id: guildId,
    content: "",
    flags: MessageFlags.Ephemeral,
    components: [],
  };
};

class Collector {
  callbacks = new Map<string, (...args: any[]) => unknown>();
  stopReason: string | null = null;
  on(event: string, callback: (...args: any[]) => unknown) {
    this.callbacks.set(event, callback);
    return this;
  }
  stop(reason: string) { this.stopReason = reason; }
  async emit(event: string, ...args: unknown[]) {
    const callback = this.callbacks.get(event);
    assert.ok(callback, `Missing ${event} handler`);
    await callback(...args);
  }
}

const panel = {
  id: messageId,
  guildId,
  async edit() {
    channelEdits++;
    throw { code: 50001, message: "Missing Access" };
  },
} as unknown as panelHelpers.PanelMessage;

function makeInteraction(collector = new Collector()) {
  const interaction = {
    guildId,
    user: { id: userId },
    deferred: false,
    replied: false,
    webhook: new InteractionWebhook(client, applicationId, "test-only-token"),
    inGuild: () => true,
    channel: { createMessageComponentCollector: () => collector },
    async reply(options: any) {
      assert.equal(options.flags, MessageFlags.Ephemeral);
      this.replied = true;
    },
    async fetchReply() { return panel; },
    editReply: ChatInputCommandInteraction.prototype.editReply,
  };
  return interaction;
}

// Exercise the real discord.js webhook serialization and REST route. The normal
// channel message endpoint deliberately fails as it did in the reported log.
const owner = makeInteraction();
owner.replied = true;
await panelHelpers.clearPanelComponents(panel, owner as any);
assert.equal(patches.length, 1);
assert.equal(patches[0].route, `/webhooks/${applicationId}/test-only-token/messages/%40original`);
assert.equal(patches[0].auth, false);
assert.deepEqual(patches[0].body.components, []);
assert.equal(channelEdits, 0);
assert.equal(warnings.length, 0);

const subCollector = new Collector();
panelHelpers.bindPanelCleanup(subCollector as any, panel, owner as any);
await subCollector.emit("end");
assert.equal(patches.length, 2);
assert.equal(channelEdits, 0);

// Deleted replies stay harmless; genuine failures remain visible.
restError = { code: 10008, message: "Unknown Message" };
await panelHelpers.clearPanelComponents(panel, owner as any);
assert.equal(warnings.length, 0);
restError = { code: 50001, message: "Missing Access" };
await panelHelpers.clearPanelComponents(panel, owner as any);
assert.equal(warnings.length, 1);
assert.equal(warnings[0][0], "[menu] failed to clear panel components");
restError = undefined;
warnings.length = 0;

const rows = [new ActionRowBuilder<ButtonBuilder>().addComponents(
  new ButtonBuilder().setCustomId("menu_close").setLabel("Close").setStyle(ButtonStyle.Secondary),
)];
mock.module("../../src/data", () => ({
  getSbkRange: () => ({ min: 1, max: 5 }),
  getGuildStatsSnapshot: () => { throw new Error("Unexpected DB access"); },
}));
mock.module("../../src/commands/menu/common", () => ({
  buildMenu: () => ({ embed: new EmbedBuilder().setTitle("Menu"), rows }),
  buildMenuHelpEmbed: () => { throw new Error("Unexpected help request"); },
  bindPanelCollect: (collector: Collector, _operation: string, handler: (...args: any[]) => unknown) => collector.on("collect", handler),
  disabledCopyOfRows: panelHelpers.disabledCopyOfRows,
  formatCountWithReading: String,
  getMenuPageByNavCustomId: () => null,
  guildMembersEmbed: () => { throw new Error("Unexpected member request"); },
  guildTopEmbed: () => { throw new Error("Unexpected ranking request"); },
  MENU_PAGE_DEFINITIONS: [{ page: 1 }],
  UNKNOWN_GUILD_MESSAGE: "Unknown guild",
}));
mock.module("../../src/commands/menu/adminActions", () => ({ handleMenuAdminAction: async () => false }));
mock.module("../../src/commands/menu/managementActions", () => ({ handleMenuManagementAction: async () => false }));
mock.module("../../src/commands/menu/permissionsAction", () => ({ handlePermissionsAction: async () => false }));
const { handleMenu } = await import("../../src/commands/system/menu");

patches.length = 0;
const mainCollector = new Collector();
const command = makeInteraction(mainCollector);
await handleMenu(command as unknown as ChatInputCommandInteraction);
await mainCollector.emit("end");
assert.equal(patches.length, 1);
assert.equal(patches[0].route, `/webhooks/${applicationId}/test-only-token/messages/%40original`);
assert.equal(patches[0].body.components[0].components[0].disabled, true);
assert.equal(rows[0].components[0].data.disabled, undefined);
assert.equal(channelEdits, 0);
assert.equal(warnings.length, 0);

await mainCollector.emit("collect", {
  customId: "menu_close",
  message: panel,
  async deferUpdate() {},
} as unknown as MessageComponentInteraction);
assert.equal(mainCollector.stopReason, "close");
assert.equal(patches.length, 2);
assert.equal(patches[1].body.content, "✅ メニューを閉じました。");
assert.equal(patches[1].body.components[0].components[0].disabled, true);
assert.equal(channelEdits, 0);

restError = { code: 50001, message: "Missing Access" };
await mainCollector.emit("end");
assert.equal(warnings.length, 1);
assert.equal(warnings[0][0], "[menu] failed to disable expired menu");
await client.destroy();
console.log("menu cleanup checks passed");
