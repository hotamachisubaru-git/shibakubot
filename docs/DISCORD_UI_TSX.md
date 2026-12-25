# Discord UI / TSX

This bot uses a tiny Discord-only JSX factory (src/discord/ui.ts), not React,
HTML or a DOM. The classic JSX transform (jsxFactory: h) emits ordinary JS
calls; the renderers produce fresh **native discord.js** builders.

## Structure

- src/commands/menu/menuView.tsx: pure menu page/help view. The page
  definitions, labels/custom IDs and permissions remain in TypeScript.
- src/discord/ui-components.tsx: reusable typed discordButtonRow and
  discordEmbed components used by TypeScript handlers.
- src/discord/ui.ts: four typed tags (row, button, embed, field).
  Rendering rejects wrong child kinds, empty/oversized button rows, and
  preserves omitted vs. explicit disabled. No browser/package dependency.
- Data queries, permission checks, command routing, selections, modals and
  interaction collectors remain TypeScript. Ephemeral cleanup uses the
  original interaction's webhook editReply rather than a channel message
  endpoint.

## Build and regression checks

    bun run build
    bunx --bun tsc --project test/tsconfig.ui-types.json
    bun test

The UI parity tests compare native Discord builder JSON against the original
implementation for all pages and help, including disabled state and fields.
The type fixture confirms invalid JSX attributes fail compilation. The
cleanup probe uses real Discord webhook serialization with stubbed REST; no
real Discord connection is needed.
