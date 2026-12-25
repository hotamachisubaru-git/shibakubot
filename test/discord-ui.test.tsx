import { expect, test } from "bun:test";
import { ActionRowBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder } from "discord.js";
import { buildMenu, buildMenuHelpEmbed } from "../src/commands/menu/buildMenu";
import { getMenuPageDefinition, MENU_PAGE_DEFINITIONS, type MenuPageDefinition } from "../src/commands/menu/menuPageDefs";
import { safeCount } from "../src/commands/menu/format";
import { discordButtonRow, discordEmbed } from "../src/discord/ui-components";
import { h, renderButtonRow, renderEmbed } from "../src/discord/ui";
import { disabledCopyOfRows } from "../src/commands/menu/panel";

// Regression oracle: original builder-based menu construction, using native
// Discord builders instead of mocks. Keep this independent of the JSX factory.
function actionSummary(def: MenuPageDefinition) {
  return def.actions.map((action, index) => `${index + 1}. **${action.label}**: ${action.summary}`).join("\n");
}

function originalMenu(min: number, max: number, page: number) {
  const current = getMenuPageDefinition(page);
  const maxPage = MENU_PAGE_DEFINITIONS.length;
  const embed = new EmbedBuilder()
    .setTitle(`しばくbot メニュー | ${current.title}`)
    .setDescription([
      "用途ごとにページを分けています（この表示は**あなたにだけ**見えます）。",
      current.summary,
      `現在のしばく回数: **${safeCount(BigInt(min))}〜${safeCount(BigInt(max))}回**`,
      `表示カテゴリ: **${current.navLabel} (${current.page}/${maxPage})**`,
    ].join("\n"))
    .addFields(
      { name: "このページでできること", value: actionSummary(current) },
      { name: "利用権限", value: current.permissionNote },
    );
  const rows: ActionRowBuilder<ButtonBuilder>[] = [];
  for (let start = 0; start < current.actions.length; start += 5) {
    rows.push(new ActionRowBuilder<ButtonBuilder>().addComponents(
      ...current.actions.slice(start, start + 5).map((action) =>
        new ButtonBuilder().setCustomId(action.customId).setLabel(action.label).setStyle(action.style),
      ),
    ));
  }
  rows.push(new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder().setCustomId("menu_page_prev").setLabel("←").setStyle(ButtonStyle.Secondary).setDisabled(current.page <= 1),
    new ButtonBuilder().setCustomId(current.navCustomId).setLabel(`${current.navLabel} ${current.page}/${maxPage}`).setStyle(ButtonStyle.Primary).setDisabled(true),
    new ButtonBuilder().setCustomId("menu_page_next").setLabel("→").setStyle(ButtonStyle.Secondary).setDisabled(current.page >= maxPage),
    new ButtonBuilder().setCustomId("menu_close").setLabel("閉じる").setStyle(ButtonStyle.Danger),
  ));
  return { embed, rows };
}

function originalHelp(min: number, max: number) {
  const maxPage = MENU_PAGE_DEFINITIONS.length;
  return new EmbedBuilder()
    .setTitle("メニューガイド")
    .setDescription([
      "`/menu` はしばき管理と保守作業を用途ごとに分けています。",
      "迷ったらまず `基本` を開き、下の矢印ボタンで各ページへ移動してください。",
      `現在のしばく回数レンジ: **${safeCount(BigInt(min))}〜${safeCount(BigInt(max))}回**`,
    ].join("\n"))
    .setFooter({ text: "搭載コマンドは /sbk 関連と /menu に限定されています。" })
    .addFields(
      ...MENU_PAGE_DEFINITIONS.map((def) => ({
        name: `${def.navLabel} (${def.page}/${maxPage})`,
        value: [def.summary, actionSummary(def), `権限: ${def.permissionNote}`].join("\n"),
      })),
    );
}

for (const [min, max] of [[1, 5], [1, 100], [1024, 100000], [0, Number.MAX_SAFE_INTEGER]]) {
  test(`TSX menu and help match old native builders at ${min}-${max}`, () => {
    for (const page of [-1, 0, 1, 2, 3, 4, 5, 99]) {
      const actual = buildMenu(min, max, page);
      const legacy = originalMenu(min, max, page);
      expect(actual.embed.toJSON()).toEqual(legacy.embed.toJSON());
      expect(actual.rows.map(row => row.toJSON())).toEqual(legacy.rows.map(row => row.toJSON()));
      expect(actual.rows.every(row => row.components.length <= 5)).toBe(true);
      const disabled = disabledCopyOfRows(actual.rows);
      expect(disabled.every(row => row.components.every(b => b.data.disabled === true))).toBe(true);
      expect(actual.rows.map(row => row.toJSON())).toEqual(legacy.rows.map(row => row.toJSON()));
    }
    expect(buildMenuHelpEmbed(min, max).toJSON()).toEqual(originalHelp(min, max).toJSON());
  });
}

test("native button row matches omitted and explicit disabled values", () => {
  for (const enabled of [true, false]) {
    const actual = discordButtonRow(
      { customId: "maintenance_on", label: "ON", style: ButtonStyle.Danger, disabled: enabled },
      { customId: "maintenance_off", label: "OFF", style: ButtonStyle.Success, disabled: !enabled },
      { customId: "maintenance_cancel", label: "キャンセル", style: ButtonStyle.Secondary },
    );
    const legacy = new ActionRowBuilder<ButtonBuilder>().addComponents(
      new ButtonBuilder().setCustomId("maintenance_on").setLabel("ON").setStyle(ButtonStyle.Danger).setDisabled(enabled),
      new ButtonBuilder().setCustomId("maintenance_off").setLabel("OFF").setStyle(ButtonStyle.Success).setDisabled(!enabled),
      new ButtonBuilder().setCustomId("maintenance_cancel").setLabel("キャンセル").setStyle(ButtonStyle.Secondary),
    );
    expect(actual).toBeInstanceOf(ActionRowBuilder);
    expect(actual.components.every(b => b instanceof ButtonBuilder)).toBe(true);
    expect(actual.toJSON()).toEqual(legacy.toJSON());
    expect(actual.components[2].data.disabled).toBeUndefined();
    expect(actual.components[0].data.disabled).toBe(enabled);
  }
});

test("embed renderer preserves all original fields and optional properties", () => {
  const fields = [
    { name: "対象", value: "テスト", inline: true },
    { name: "データ", value: "1" },
    { name: "空ではない", value: "2", inline: false },
  ];
  const base = {
    title: "テスト",
    description: "改行\n本文",
    color: 0x57f287,
    author: { name: "Test", iconURL: "https://example.com/a.png" },
    url: "https://example.com",
    thumbnail: "https://example.com/b.png",
    footer: { text: "最終" },
  };
  const legacy = new EmbedBuilder().setColor(base.color).setAuthor(base.author)
    .setTitle(base.title).setDescription(base.description).setURL(base.url)
    .setThumbnail(base.thumbnail).setFooter(base.footer).addFields(...fields);
  expect(discordEmbed({ ...base, fields }).toJSON()).toEqual(legacy.toJSON());
  const withChildren = renderEmbed(
    <embed {...base} fields={[fields[0]]}>
      <field {...fields[1]} />
      {[[<field {...fields[2]} />], false, null]}
    </embed>,
  );
  expect(withChildren).toBeInstanceOf(EmbedBuilder);
  expect(withChildren.toJSON()).toEqual(legacy.toJSON());
  expect(discordEmbed({ title: "x" }).toJSON()).toEqual(new EmbedBuilder().setTitle("x").toJSON());
});

test("renderer rejects wrong child types rather than emit invalid Discord payloads", () => {
  expect(() => renderButtonRow(<row><field name="x" value="y" /></row>)).toThrow("row accepts only buttons");
  expect(() => renderEmbed(<embed><button customId="x" label="y" style={ButtonStyle.Primary} /></embed>)).toThrow("embed accepts only fields");
  expect(() => renderButtonRow(<embed title="wrong" />)).toThrow("expected row");
  expect(() => renderButtonRow(<row />)).toThrow("row needs 1-5 buttons");
  expect(() => renderButtonRow(<row>{Array.from({ length: 6 }, (_, index) => <button customId={String(index)} label="X" style={ButtonStyle.Primary} />)}</row>)).toThrow("row needs 1-5 buttons");
});

test("explicit children prop works and is not silently discarded", () => {
  const child = <button customId="x" label="X" style={ButtonStyle.Primary} />;
  const explicit = renderButtonRow(<row children={child} />);
  expect(explicit.toJSON()).toEqual(discordButtonRow({ customId: "x", label: "X", style: ButtonStyle.Primary }).toJSON());
  expect(() => renderButtonRow(<row children={child}>{child}</row>)).toThrow("children supplied twice");
});
