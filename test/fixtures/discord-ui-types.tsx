import { ButtonStyle } from "discord.js";
import { h, renderButtonRow, renderEmbed } from "../../src/discord/ui";
renderButtonRow(<row><button customId="ok" label="OK" style={ButtonStyle.Primary} /></row>);
renderEmbed(<embed title="Test"><field name="X" value="Y" inline={false} /></embed>);
// @ts-expect-error Discord button must have a label.
const invalidButton = <button customId="x" style={ButtonStyle.Primary} />;
// @ts-expect-error Raw browser/React tags aren't part of this vocabulary.
const invalidTag = <div />;
// @ts-expect-error Unknown button property.
const invalidProp = <button customId="x" label="X" style={ButtonStyle.Primary} onClick={() => null} />;
// @ts-expect-error Embed field value must be a string.
const invalidField = <field name="A" value={1} />;
// @ts-expect-error Embed title must be a string.
const invalidTitle = <embed title={123} />;
// @ts-expect-error Link buttons use URL rather than an interaction custom ID.
const invalidStyle = <button customId="link" label="Link" style={ButtonStyle.Link} />;
