/** Pure TSX views called from TypeScript interaction handlers. */
import { h, renderButtonRow, renderEmbed, type DiscordButtonProps, type DiscordEmbedProps } from "./ui";

export function discordButtonRow(...buttons: readonly DiscordButtonProps[]) {
  return renderButtonRow(
    <row>{buttons.map((button) => <button {...button} />)}</row>,
  );
}

export function discordEmbed(props: DiscordEmbedProps) {
  return renderEmbed(<embed {...props} />);
}
