/** Pure presentation: the page definitions, actions and handlers stay TypeScript. */
import { ButtonStyle, type ActionRowBuilder, type ButtonBuilder, type EmbedBuilder } from "discord.js";
import { h, renderButtonRow, renderEmbed } from "../../discord/ui";
import { safeCount } from "./format";
import { getMenuPageDefinition, MENU_PAGE_DEFINITIONS, type MenuPageDefinition } from "./menuPageDefs";

function buildActionSummary(pageDefinition: MenuPageDefinition): string {
  return pageDefinition.actions
    .map((action, index) => `${index + 1}. **${action.label}**: ${action.summary}`)
    .join("\n");
}

function buildActionRows(pageDefinition: MenuPageDefinition): ActionRowBuilder<ButtonBuilder>[] {
  const rows: ActionRowBuilder<ButtonBuilder>[] = [];
  for (let start = 0; start < pageDefinition.actions.length; start += 5) {
    rows.push(renderButtonRow(
      <row>
        {pageDefinition.actions.slice(start, start + 5).map((action) =>
          <button customId={action.customId} label={action.label} style={action.style} />,
        )}
      </row>,
    ));
  }
  return rows;
}

export function buildMenuHelpEmbed(min: number, max: number): EmbedBuilder {
  const maxPage = MENU_PAGE_DEFINITIONS.length;
  return renderEmbed(
    <embed
      title="メニューガイド"
      description={[
        "`/menu` はしばき管理と保守作業を用途ごとに分けています。",
        "迷ったらまず `基本` を開き、下の矢印ボタンで各ページへ移動してください。",
        `現在のしばく回数レンジ: **${safeCount(BigInt(min))}〜${safeCount(BigInt(max))}回**`,
      ].join("\n")}
      footer={{ text: "搭載コマンドは /sbk 関連と /menu に限定されています。" }}
    >
      {MENU_PAGE_DEFINITIONS.map((pageDefinition) => (
        <field
          name={`${pageDefinition.navLabel} (${pageDefinition.page}/${maxPage})`}
          value={[
            pageDefinition.summary,
            buildActionSummary(pageDefinition),
            `権限: ${pageDefinition.permissionNote}`,
          ].join("\n")}
        />
      ))}
    </embed>,
  );
}

export function buildMenu(min: number, max: number, page: number = 1) {
  const currentPage = getMenuPageDefinition(page);
  const maxPage = MENU_PAGE_DEFINITIONS.length;
  const embed = renderEmbed(
    <embed
      title={`しばくbot メニュー | ${currentPage.title}`}
      description={[
        "用途ごとにページを分けています（この表示は**あなたにだけ**見えます）。",
        currentPage.summary,
        `現在のしばく回数: **${safeCount(BigInt(min))}〜${safeCount(BigInt(max))}回**`,
        `表示カテゴリ: **${currentPage.navLabel} (${currentPage.page}/${maxPage})**`,
      ].join("\n")}
    >
      <field name="このページでできること" value={buildActionSummary(currentPage)} />
      <field name="利用権限" value={currentPage.permissionNote} />
    </embed>,
  );

  const rows = buildActionRows(currentPage);
  rows.push(renderButtonRow(
    <row>
      <button customId="menu_page_prev" label="←" style={ButtonStyle.Secondary} disabled={currentPage.page <= 1} />
      <button customId={currentPage.navCustomId} label={`${currentPage.navLabel} ${currentPage.page}/${maxPage}`} style={ButtonStyle.Primary} disabled={true} />
      <button customId="menu_page_next" label="→" style={ButtonStyle.Secondary} disabled={currentPage.page >= maxPage} />
      <button customId="menu_close" label="閉じる" style={ButtonStyle.Danger} />
    </row>,
  ));

  return { embed, rows };
}
