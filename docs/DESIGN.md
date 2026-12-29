# Design system

The interface is a **till and its receipt book**. Carbon-blue ink is the brand, the pink duplicate slip means money going out or
something still waiting on a person, and paper has a torn edge. That idea is spent in a few places (the till tape, approval
slips, the logo, the public page and the onboarding receipt). Everything else stays quiet.

## Where things are

| | |
|---|---|
| Tokens, type, motion keyframes | `src/app/globals.css` |
| Logo and wordmark | `src/components/brand.tsx`, exported files in `public/brand` |
| Icons: 24px grid, 1.75px stroke, square ends | `src/components/icons.tsx` |
| Buttons, cards, sheets, menus, fields, tables, empty and sample states | `src/components/ui` |
| Charts | `src/components/charts` |
| Shell: sidebar, top bar, tab bar, drawer, search, theme | `src/components/shell` |
| Entry sheets, product keys | `src/components/entry` |
| Filters and pages kept in the address | `src/components/ui/url-filters.tsx`, read by `src/app/filters.ts` |
| Receipt, ledger and stock history tables | `src/components/receipt.tsx`, `ledger-table.tsx`, `movement-table.tsx` |
| Copilot panel, page and conversation | `src/components/copilot` |
| Public page: hero scene, sections, scroll movement | `src/app/welcome`, `src/components/landing` |

## Rules

- **Colour:** use tokens, never hex, in components. `in` and `out` are the only chart colours. They were checked for colour-blind
  separation and contrast in both themes, so check again before changing them. Status colours always come with a word or icon.
- **Type:** Archivo only. `display` for titles, `figures` for amounts, `tabular-nums` in columns. It includes ₦, GH₵ and ₹.
- **Figures:** `<Figure>` rolls the characters of a string the server formatted. Never count up a number in the browser.
- **Layout:** pages respond to their container (`@2xl:`), not the window, because the copilot panel can take 25rem of it.
- **Phones:** lists replace tables, sheets replace dialogs, and the + in the tab bar holds the main actions. Touch targets are 44px.
- **Money direction:** + and − only where money moved. A sale has no sign, because it may not be paid.
- **Undoing:** a posted record offers Void with a reason, never Delete. Say what will change before the button.
- **Who is speaking:** every copilot reply carries a label: a model, the records, or test mode. Name a model only when the server says it answered.
- **Printing:** `print:hidden` on everything but the record. A receipt never shows cost or profit.
- **Motion:** one curve in, one out, under 600ms for anything that follows a tap. Pages wrap themselves in `<Page>` and links pass
  `transitionTypes` so movement matches the menu. Nothing waits for an animation, and reduced motion turns all of it off.
- **Public page motion:** scroll movement is CSS scroll timelines, off the main thread, and the page is complete without them.
  Motion (`motion/react`) is used where something enters, leaves or is dragged. The looping hero scene has a pause control and
  stops when it is off screen.
- **Public page claims:** a section about something that is not built carries a "Coming next" chip. Remove it when the real
  thing works, not before. No testimonials, customer counts or partner logos that are not real.
- **Paper in the dark:** reports and papers carry `scheme-light`, which redeclares every token in its light step. Any colour token works inside it.
- **Sample data:** lives in `src/sample`, is shown only inside `<SampleFrame>`, and is deleted when its module arrives. The public page
  uses `src/sample/landing.ts` with `<SampleFrame showcase>`; `tests/landing-sample.test.ts` checks that its figures add up.
