# 22 Brotkrumen

A new element: the breadcrumb at the top of a page that sits below another page, where the back link is today. Same format as `02-components.md`. Ref: `reference/Breadcrumbs.dc.html` with `BreadcrumbTrail`. Frame ids in brackets. `?sec=A|B|C` shows one section, `?sec=A2` one frame; `?theme=both|light|dark`.

Every Event name and picture in the reference is made up („Herbst-Zocken“, initials on a tint). Game names are titles from the library, not people. Nothing shows a real User or Event (`docs/personal-data.md`).

**No new token.**

## Index
- [`PageBreadcrumb`](#pagebreadcrumb) new (replaces the back link on four pages)
- [Trails](#trails)
- [Truncation](#truncation)
- [Desktop / mobile](#desktop--mobile)
- [States](#states)
- [Page heads (change)](#page-heads-change)
- [Copy keys](#copy-keys)
- [Decisions](#decisions)
- [Open questions → issues to file](#open-questions--issues-to-file)

---

## PageBreadcrumb
**Scope:** next · **Ref:** A1–A5, B1–B5, C1–C3

- **Props / variants:** `crumbs: { label: string, to?: RouteLocation, name?: boolean }[]` (last = current page, no `to`; `name: true` marks the game or Event crumb, the only one that may be cut). The variant follows the viewport: **`trail`** ≥ md (980), **`back`** < md. No prop for it.
- **Placement:** first child of the stage, above the page head, where `‹ Bibliothek` is today. `margin: -6px 0 2px -10px`: the 6 px of air above the pill line it up with the stage padding, and the 10 px pull puts the first label (or the chevron) on the content edge. The h1 follows directly (page heads below).
- **Elements (`trail`):** `<nav aria-label="Du bist hier">` › `<ol>` row, 44 high, `display: flex`, no wrap, `min-width: 0`.
  - **Link crumb** `<a>`: 44 high (the hit area), `display: flex; align-items: center`. Inside it the **pill**: 32 high, padding 0 8, 2 px border, radius 999. Label 14 / 700, line 20, one line, `ink-2` at rest.
  - **Current crumb** `<span aria-current="page">`: 44 high, padding 0 10 (same text position as a pill's label), 14 / 800 `ink`. Not a link, not focusable, no hover.
  - **Separator**: `chevron-right` 14, stroke 2, `ink-2`, centred in a 16 × 44 box, before every crumb but the first. `aria-hidden="true"` (CSS or an icon, never a „›“ character in the text).
- **Elements (`back`):** `<nav aria-label="Zurück">` with one link, no list: the **parent** crumb only, as a pill with `chevron-left` 16 before the label, gap 2, padding 0 10 0 4. Same type and states as a link crumb. The current page is not repeated (the h1 says it).
- **Slots:** —
- **Accessibility:** landmark `nav`; the trail is an `<ol>`; the current crumb carries `aria-current="page"`. Separators are hidden. Truncation is visual only (`text-overflow`), so the full name stays in the accessible name. Tab order: the links left to right, then the page.
- **Motion:** background, border and colour `dur-fast` `ease-snap`; shadow and transform `dur-instant` `ease-snap`. Reduced: the same (these are state changes, not movement; no transition is needed, but none overshoots).

## Trails
**Ref:** A1–A4 (1440), B1–B4 (390)

| Page | ≥ md trail [A] | < md back link [B] |
|---|---|---|
| Game detail | **Bibliothek** › {game} | ‹ Bibliothek |
| Game edit | **Bibliothek** › **{game}** › Bearbeiten | ‹ {game} |
| New game | **Bibliothek** › Neues Spiel | ‹ Bibliothek |
| Event settings | **{Event}** › Einstellungen | ‹ {Event} |
| A finished Event opened from Archiv (0.38, #1106) | **Archiv** › {Event} | ‹ Archiv |

Bold = link. Links go to the parent routes (library, the game's detail page, the Event page). **No Home crumb**: the logo is Home, and the header nav marks the area (Bibliothek, or Events with the Event name under it).

### Which pages have a trail (0.38, #1106)
The rule for every page, also one added later:

1. **A page below another page has the trail**, in place of a back link: its address or its content belongs to one parent (a game to the Bibliothek, the settings to their Event). A sub-page of Profil or Admin gets „**Profil** › …“ or „**Admin** › …“ the day it exists; today both are single pages with sections, so there is none.
2. **A page the header's navigation leads to has none** (Events, Bibliothek, Archiv, Profil, Admin): the header marks it.
3. **A page that is reached from anywhere** (Neuigkeiten, Impressum, Datenschutz, „Neues Event“) keeps its `BackLink`, which goes back to where one came from.
4. **An Event is reached from anywhere**, so its trail goes by the way one took: opened from Archiv it shows „**Archiv** › {Event}“, opened any other way (Home, an Event link, a new tab) nothing. The origin is the address before this one in the browser's own history entry: it stays through a reload and a way back, and a copied link never carries it. The link leads back to the list with its chip and search. Only a finished Event shows it, since only those are in the Archive. On a phone it sits above the Event view, not above „Tabelle“, „Chat“ or „Aktivität“. After a reload it appears once the page is mounted, because the server does not know the way.

## Truncation
**Ref:** A5, B5

- **Only the name crumb gives way** (`name: true`: the game or the Event, link or current). `Bibliothek`, `Bearbeiten`, `Neues Spiel` and `Einstellungen` are `flex: none` and never shrink.
- ≥ md: the name crumb is `flex: 0 1 auto; min-width: 0; max-width: 320px` (the pill / span incl. padding); the label inside is `overflow: hidden; text-overflow: ellipsis; white-space: nowrap` („…“). 320 px ≈ 40 characters at 14 / 700.
  - With the cap the widest trail (Bibliothek › {game} › Bearbeiten) is ≈ 560 px; the stage is ≥ 932 px from md, so the trail is **always one line** and nothing else is ever cut.
  - Trail 1: the current crumb is cut. Trail 2: the middle crumb is cut, „Bearbeiten“ stays whole. Trail 4: the Event is cut. Trail 3 has nothing to cut.
- < md: the back link is `max-width: 100%` of the stage (362 at 390) and its label is cut the same way. The chevron never goes.
- The full name shows in the app's tooltip (0.26-2, #873; spec #1037: no native `title`), **only when cut** (`scrollWidth > clientWidth`, measured after mount, on name change and on resize), so short names get no tooltip.

## Desktop / mobile
- **≥ md (980), e.g. 1440** [A1–A5]: the full trail. Stage 1100 centred, padding 24; the row sits at the top of the stage.
- **< md, e.g. 390** [B1–B5]: the header (56) has no room and the stage is 362 wide, so only the parent stays: „‹ Bibliothek“, „‹ {game}“, „‹ {Event}“. Same rule on a tablet below 980: one breakpoint, no measuring.
- Both widths keep every link 44 high.

## States
**Ref:** C1 (anatomy), C2 (states), C3 (live); Hell and Dunkel, same tokens

| State | Pill | Label |
|---|---|---|
| Ruhe | border 2 px `transparent`, background `transparent`, no shadow | `ink-2` |
| Hover | border `line`, `surface`, `shadow-sm` | `ink` |
| Fokus (`:focus-visible`) | hover look + 3 px `focus` outline, offset 3 (follows the radius) | `ink` |
| Gedrückt (`:active`) | border `line`, `paper-2`, no shadow, `translate(3px, 3px)` (into its shadow) | `ink` |
| Aktuell | no pill | `ink`, 800 |
| Trenner | — | `ink-2`, never changes |

- The border exists at rest (transparent), so hover never shifts the layout.
- States sit on the **pill**, the hit area is the **link**: `a:hover .pill`, `a:focus-visible .pill`, `a:active .pill`. Hovering anywhere in the 44 px box lights the pill.
- Touch: no hover; pressed shows on `:active`. Set `-webkit-tap-highlight-color: transparent` (the pressed look replaces it).
- Dunkel: the pill is `surface` (#221b2b) with the cream `line` and the dark `shadow-sm`; the label is `ink-2` (8.4 : 1 on paper) at rest.

## Page heads (change)
**Ref:** A1–A4, B1–B4

The trail says where you are, so the kicker line above the h1 goes on these pages:
- **Game detail**: `‹ Bibliothek` → the breadcrumb. h1 = the game (unchanged).
- **Game edit**: kicker „Bearbeiten“ + h1 {game} → breadcrumb + h1 **„Spiel bearbeiten“** (`library.editTitle`, new). The game's name is in the trail (≥ md) or the back link (< md), so it isn't shown twice.
- **New game**: kicker „Bibliothek“ + h1 „Spiel anlegen“ → breadcrumb + h1 „Spiel anlegen“ (`library.create`, unchanged). The crumb names the page („Neues Spiel“), the h1 the action.
- **Event settings**: breadcrumb + h1 „Einstellungen“.

---

## Copy keys
```
breadcrumb.label        Du bist hier          (nav aria-label of the trail, ≥ md)
common.back             Zurück                (existing; nav aria-label of the back link, < md)
nav.library             Bibliothek            (existing; first crumb of the library trails)
nav.archive             Archiv                (existing; first crumb of a finished Event opened from Archiv, 0.38)
breadcrumb.edit         Bearbeiten            (current crumb, game edit)
breadcrumb.newGame      Neues Spiel           (current crumb, new game)
breadcrumb.settings     Einstellungen         (current crumb, Event settings)
library.editTitle       Spiel bearbeiten      (new h1 of the edit page; was the game name under the kicker „Bearbeiten“)
library.create          Spiel anlegen         (existing; h1 of the new-game page)
```
`{game}` and `{Event}` are data (the game's and the Event's names), not keys.

## Decisions
1. **Only the name gives way.** The fixed words are short and tell you where you are; the name is the only variable part, so it is the only one cut. On desktop a 320 px cap keeps the trail a trail and on one line.
2. **Below md: only the parent.** A 362 px stage can't hold three crumbs with a long name; „‹ {parent}“ is what the back link already was, now 44 high and with states. The h1 names the current page.
3. **No kicker.** The trail and the kicker said the same thing.
4. **Text until touched.** At rest a crumb is quiet `ink-2` text so the page's h1 leads; the Memphis pill (line, offset shadow, press into the shadow) appears on hover, focus and press.
5. **No Home crumb, no new token.**

## Open questions → issues to file
1. **Implement `PageBreadcrumb`** and use it on the four pages; remove the kicker on game edit and new game; add `library.editTitle`. Label: next.
2. **More pages?** Other pages below a page (Profil › Einstellungen, Admin › …, Archiv › {Event}) could get the same trail. This hand-off covers the four only. Label: question. **Settled (0.38, #1106):** § Which pages have a trail.
3. **Name length limits.** The cap works for any length, but the server limits for game and Event names are not written down anywhere; worth fixing them (and testing the trail at the limit). Label: question. **Settled (0.36.3, #1107):** 60 characters each, in the README's § Length limits and the glossary; the trail is tested at the limit.
