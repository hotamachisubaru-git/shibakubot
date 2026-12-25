import {
  ActionRowBuilder,
  ButtonBuilder,
  EmbedBuilder,
  type APIEmbedField,
  type ButtonStyle,
} from "discord.js";

/**
 * A tiny Discord-only JSX vocabulary. JSX does not create DOM elements:
 * the factory describes button rows and embeds, then the renderers return
 * fresh, native discord.js builders.
 */
export type DiscordButtonProps = Readonly<{
  customId: string;
  label: string;
  style: Exclude<ButtonStyle, ButtonStyle.Link | ButtonStyle.Premium>;
  disabled?: boolean;
}>;

export type DiscordEmbedProps = Readonly<{
  title?: string;
  description?: string;
  footer?: Parameters<EmbedBuilder["setFooter"]>[0];
  author?: Parameters<EmbedBuilder["setAuthor"]>[0];
  color?: Parameters<EmbedBuilder["setColor"]>[0];
  url?: Parameters<EmbedBuilder["setURL"]>[0];
  thumbnail?: Parameters<EmbedBuilder["setThumbnail"]>[0];
  fields?: readonly APIEmbedField[];
}>;

type PropsByTag = {
  row: { children?: Child };
  button: DiscordButtonProps;
  embed: DiscordEmbedProps & { children?: Child };
  field: Readonly<APIEmbedField>;
};

type Tag = keyof PropsByTag;

type DiscordNode = {
  [K in Tag]: Readonly<{
    tag: K;
    props: PropsByTag[K];
    children: readonly Child[];
  }>;
}[Tag];

type Child = DiscordNode | readonly Child[] | null | undefined | false;

export function h<K extends Tag>(
  tag: K,
  props: PropsByTag[K] | null,
  ...children: Child[]
): DiscordNode {
  // TypeScript's JSX result has a single Element type. The discriminant
  // preserves each tag's attributes for the renderer.
  const attributes = props ?? {};
  const suppliedChildren = "children" in attributes ? attributes.children as Child : undefined;
  if (suppliedChildren !== undefined && children.length > 0) {
    throw new TypeError("Discord UI: children supplied twice");
  }
  return {
    tag,
    props: attributes,
    children: suppliedChildren === undefined ? children : [suppliedChildren],
  } as DiscordNode;
}

// Only our four Discord tags are legal JSX; no React or browser dependency.
export namespace h {
  export namespace JSX {
    export type Element = DiscordNode;
    export interface ElementChildrenAttribute { children: unknown; }
    export type IntrinsicElements = PropsByTag;
  }
}

function flatten(children: readonly Child[]): DiscordNode[] {
  const nodes: DiscordNode[] = [];
  for (const child of children) {
    if (child === null || child === undefined || child === false) continue;
    if ("tag" in child) nodes.push(child);
    else nodes.push(...flatten(child));
  }
  return nodes;
}

export function renderButtonRow(node: DiscordNode): ActionRowBuilder<ButtonBuilder> {
  if (node.tag !== "row") throw new TypeError("Discord UI: expected row");
  const buttonNodes = flatten(node.children);
  if (buttonNodes.length < 1 || buttonNodes.length > 5) {
    throw new RangeError("Discord UI: row needs 1-5 buttons");
  }
  const buttons = buttonNodes.map((child) => {
    if (child.tag !== "button" || child.children.length !== 0) {
      throw new TypeError("Discord UI: row accepts only buttons");
    }
    const { customId, label, style, disabled } = child.props;
    const button = new ButtonBuilder()
      .setCustomId(customId)
      .setLabel(label)
      .setStyle(style);
    // Omitted disabled is not serialized; explicit false is preserved.
    if (disabled !== undefined) button.setDisabled(disabled);
    return button;
  });
  return new ActionRowBuilder<ButtonBuilder>().addComponents(...buttons);
}

export function renderEmbed(node: DiscordNode): EmbedBuilder {
  if (node.tag !== "embed") throw new TypeError("Discord UI: expected embed");
  const p = node.props;
  const embed = new EmbedBuilder();
  if (p.title !== undefined) embed.setTitle(p.title);
  if (p.description !== undefined) embed.setDescription(p.description);
  if (p.color !== undefined) embed.setColor(p.color);
  if (p.author !== undefined) embed.setAuthor(p.author);
  if (p.url !== undefined) embed.setURL(p.url);
  if (p.thumbnail !== undefined) embed.setThumbnail(p.thumbnail);
  if (p.footer !== undefined) embed.setFooter(p.footer);

  const fields = flatten(node.children).map((child) => {
    if (child.tag !== "field" || child.children.length !== 0) {
      throw new TypeError("Discord UI: embed accepts only fields");
    }
    return child.props;
  });
  if (p.fields !== undefined || fields.length > 0) {
    embed.addFields(...(p.fields ?? []), ...fields);
  }
  return embed;
}
