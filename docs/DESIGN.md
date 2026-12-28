# Design system

The interface is a **till and its receipt book**. Carbon-blue ink is the brand, the pink duplicate slip means money going out or
something still waiting on a person, and paper has a torn edge. That idea is spent in a few places (the till tape, approval
slips, the logo). Everything else stays quiet.

## Where things are

| | |
|---|---|
| Tokens, type, motion keyframes | `src/app/globals.css` |
| Logo and wordmark | `src/components/brand.tsx`, exported files in `public/brand` |
| Icons: 24px grid, 1.75px stroke, square ends | `src/components/icons.tsx` |
| Buttons, cards, sheets, menus, fields, tables, empty and sample states | `src/components/ui` |
| Charts | `src/components/charts` |
| Shell: sidebar, top bar, tab bar, drawer, search, theme | `src/components/shell` |
| Entry sheets | `src/components/entry` |
| Copilot panel, page and conversation | `src/components/copilot` |

## Rules

- **Colour:** use tokens, never hex, in components. `in` and `out` are the only chart colours. They were checked for colour-blind
  separation and contrast in both themes, so check again before changing them. Status colours always come with a word or icon.
- **Type:** Archivo only. `display` for titles, `figures` for amounts, `tabular-nums` in columns. It includes ₦, GH₵ and ₹.
- **Figures:** `<Figure>` rolls the characters of a string the server formatted. Never count up a number in the browser.
- **Layout:** pages respond to their container (`@2xl:`), not the window, because the copilot panel can take 25rem of it.
- **Phones:** lists replace tables, sheets replace dialogs, and the + in the tab bar holds the main actions. Touch targets are 44px.
- **Motion:** one curve in, one out, under 600ms for anything that follows a tap. Pages wrap themselves in `<Page>` and links pass
  `transitionTypes` so movement matches the menu. Nothing waits for an animation, and reduced motion turns all of it off.
- **Sample data:** lives in `src/sample/data.ts`, is shown only inside `<SampleFrame>`, and is deleted when its module arrives.
