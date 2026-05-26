# Discord Toolbox

TypeScript Tampermonkey userscript bundling three Discord power-tools behind a single toolbar button: attachment scraping, 24-hour message counting, and a two-phase user profiler.

> **Reading this doc to fix something broken?** Jump straight to [DOM Spec — fixing it after Discord redeploys](#dom-spec--fixing-it-after-discord-redeploys). Every selector and React-fiber assumption the script depends on is itemised there with the exact source file.

## Features

### 🗂 Attachment Collector
Scrape image attachments (`.png`, `.jpg`, `.jpeg`, `.webp`) posted by a specific user in the current channel and export to a `.txt` file (one URL per line, grouped by message).

- Filters out UI noise: emojis, avatars, server icons, stickers, role icons, embed avatars
- Dedupes by query-stripped URL but exports the full raw URL (preserves CDN params)
- Carries author identity across grouped/continuation messages

### ⏱ 24h Message Counter
Count every message posted in the current channel within the last 24 hours.

- Uses Discord snowflake IDs (top 42 bits = ms since Discord epoch) — no API calls
- Stops as soon as a message older than the cutoff is reached

### 👥 Profiler
Two-phase user harvester. Designed for welcome / join-event channels.

- **Phase A** — scroll the channel, collect every user mentioned in **system messages only** (joins, welcomes, boosts). Author-posted messages are skipped. Output: JSON array of `{userId, username, msgId, messageId, channelId, guildId, messageLink}`.
- **Phase B** — iterate the harvested users, jump to each one's message via React-Router (in-app), open the popout → click **View Full Profile**, scrape display name, member-since (Discord + server), roles, connections (PSN, Steam, X, Spotify, etc.). Output: JSON array with the Phase A fields merged with the scraped profile data.

Phases run via separate buttons. Each has its own export.

Built-in resilience:
- Each profile waits for the actual fetch payload (not just the empty modal shell) before scraping
- 1.2s base throttle between profiles (≈50/min, under Discord's profile-fetch rate limit)
- One automatic retry per user on failure, with exponential backoff
- 5-consecutive-failures trigger a 30s pause (assumes rate-limit window)
- Every iteration first closes any leftover dialog so a stuck modal can't block subsequent clicks

## Install

The committed [`dist/discord-toolbox.user.js`](dist/discord-toolbox.user.js) is install-ready — no toolchain needed.

1. Install [Tampermonkey](https://www.tampermonkey.net/) in your browser
2. Open Tampermonkey dashboard → **Create a new script**
3. Paste the contents of [`dist/discord-toolbox.user.js`](dist/discord-toolbox.user.js)
4. Save (Ctrl+S)
5. Reload Discord

A small 🥷 button appears in the Discord toolbar (left of the Inbox icon).

## Usage

Click 🥷 → panel opens with three tabs.

### Attachments tab
| Field | Notes |
|-------|-------|
| Channel ID | Auto-filled from the current URL |
| User ID | Numeric snowflake (10–20 digits) — right-click user in Discord with Developer Mode on |
| Max scroll attempts | Safety cap; defaults to 300 |
| ▶ Start | Begins scrolling upward and collecting |
| ■ Stop | Halts after the current scroll cycle |
| ↓ Export .txt | Appears once URLs have been collected |

### 24h Count tab
| Field | Notes |
|-------|-------|
| Max scroll attempts | Safety cap; defaults to 300 |
| ⏱ Count 24h | Scrolls upward, counts, stops at the 24h cutoff |

### Profiler tab
| Control | Notes |
|---------|-------|
| Max scroll attempts | Phase A scroll cap; defaults to 300 |
| ▶ Run A | Scrolls + harvests users from system messages |
| ▶ Run B | Iterates harvested users, opens each profile, scrapes details |
| ↓ Export A / Export B | One JSON download per phase |

### Shared
**Scroll speed delay** (100–2000ms, default 500ms) controls the throttle between scroll cycles for the scrollers. Persisted in `localStorage` under key `dac-scroll-delay`. For Phase B it also sets the *floor* between profile clicks — but the script clamps the actual delay to at least 1.2s regardless of slider value.

## Develop

Requires Node 20+ and pnpm.

```bash
pnpm install        # one-time
pnpm check          # tsc --noEmit (strict type check)
pnpm build          # bundle src/main.ts → dist/discord-toolbox.user.js
pnpm watch          # rebundle on every save
pnpm all            # check + build
```

After editing source: `pnpm build`, then either re-paste [`dist/discord-toolbox.user.js`](dist/discord-toolbox.user.js) into Tampermonkey **or** add `// @require file:///absolute/path/to/dist/discord-toolbox.user.js` to a thin install-shim userscript and Tampermonkey will reload it on every page load.

### Build internals

[`build.mjs`](build.mjs) does two things:

1. Calls esbuild to bundle `src/main.ts` as a single IIFE, ES2022 target, no minification (so users can read what they're installing)
2. Prepends the Tampermonkey `==UserScript==` metadata block, version pulled from `package.json`

It also self-locates the esbuild native binary inside pnpm's `.pnpm` store, so you don't need to run `pnpm approve-builds esbuild` before the first build.

### Header changes

If you change `@name`, `@namespace`, `@match`, `@grant`, or `@run-at` in [`build.mjs`](build.mjs), Tampermonkey treats the result as a **new** script rather than upgrading the existing one. Bumping `version` in [`package.json`](package.json) just triggers Tampermonkey's update flow.

## Source layout

```
discord-toolbox-ts/
  package.json              # esbuild + typescript only, no framework
  tsconfig.json             # strict mode, ES2022, DOM lib
  build.mjs                 # esbuild + Tampermonkey-header injection
  dist/
    discord-toolbox.user.js # COMMITTED — what users install
  src/
    main.ts                 # entry: init() + DOM-ready hook
    config.ts               # CFG, scroll-delay constants
    selectors.ts            # all CSS selectors centralised
    types.ts                # User, Profile, Connection, fiber shapes
    state.ts                # collector / counter / profiler runtime stores
    util/
      sleep.ts
      scroll.ts             # findScroller, scrollAndWaitForLoad, channel/guild ID parse
      fiber.ts              # userFromFiber, getDiscordHistory (typed)
      dom.ts                # waitForElement, pressEscape, closeAllDialogs
    features/
      collector.ts          # Attachment scraper
      counter.ts            # 24h message counter
      profiler/
        phaseA.ts           # harvest joiners from system messages
        phaseB.ts           # iterate users with rate-limit handling
        scrape.ts           # extractProfileData, scrapeOneProfile
        navigate.ts         # jumpToMessageLink (history.push)
        export.ts           # JSON download for either phase
    ui/
      style.ts              # injected CSS + panel HTML
      panel.ts              # createUI: assembles toggle, panel, tabs, slider
      toolbar.ts            # watchForInbox
      bindings/
        collector.ts        # Attachment Collector button handlers
        counter.ts          # 24h Counter handlers
        profiler.ts         # Phase A / Phase B handlers
```

## How it works

All three features share these primitives:

- `findScroller()` ([`src/util/scroll.ts`](src/util/scroll.ts)) — walks up from the messages `<ol>` to find the nearest scrollable ancestor
- `scrollAndWaitForLoad()` ([`src/util/scroll.ts`](src/util/scroll.ts)) — sets `scrollTop = 0` and resolves via `MutationObserver` as soon as new `<li>` elements are injected (faster than a fixed sleep, with a fallback timeout)
- `watchForInbox()` ([`src/ui/toolbar.ts`](src/ui/toolbar.ts)) — every 300ms, re-anchors the toolbar button next to the Inbox button (Discord re-renders the toolbar on SPA navigation)
- React-fiber walks ([`src/util/fiber.ts`](src/util/fiber.ts)) — for any data Discord no longer exposes via DOM attributes (user IDs in mentions, the React-Router `history` singleton)

## DOM Spec — fixing it after Discord redeploys

Discord rotates hashed class names (e.g. `username__703b9` → `username__abcde`) on most deploys. The script defends against this by matching only the stable **prefix + separator** part of each class (e.g. `[class*="username"]`, `[class*="connection__"]`). When Discord renames the prefix itself, you'll need to find the new one and update the relevant entry in [`src/selectors.ts`](src/selectors.ts).

> **Diagnostic tooling already in place:** Phase A logs the first three `<li>` elements it sees to the browser console with `[STB:profiler]` prefix, including each one's `outerHTML`, `isSystem`, and `mention` results — start there. Phase B's exported JSON includes `raw.headings` (every `<h1>`/`<h2>` text) per profile so you can see which sections were present even if the values came back null.

### How to update a selector

1. Open the broken section of Discord (the channel for Phase A, a profile modal for Phase B).
2. DevTools → Elements panel → inspect the element you care about.
3. Note its class name. The script matches by partial substring, so usually the only update needed is to swap the prefix portion (the part before `_` or `__`).
4. Edit the corresponding entry in [`src/selectors.ts`](src/selectors.ts) and rebuild (`pnpm build`).

If a React fiber prop name changes (e.g. `props.user` becomes `props.member.user`), update the *fiber-walk* function in [`src/util/fiber.ts`](src/util/fiber.ts) instead.

### Phase A — system message detection

Identifying which `<li>` is a join/welcome system message (vs. a user-authored message). Source: [`src/features/profiler/phaseA.ts`](src/features/profiler/phaseA.ts) → `isSystemMessage()`.

| What | Spec | Selector key |
|------|------|--------------|
| Inner div with hashed system class | Element matching `[class*="systemMessage" i]` or `[class*="SystemMessage"]` | `systemMessageInner`, `systemMessageInnerAlt` |
| Fallback heuristic | No `<h3>` AND no `[class*="messageContent"]` ⇒ system | `messageHeader`, `messageContent` |

If both checks miss, run Phase A once and check the console — the diagnostic log shows `isSystem: false` for elements that should match. Find the new system-message class name and add it to the selector list.

### Phase A — extracting the joiner's user ID

Modern Discord no longer puts `data-user-id` on system-message mentions. The user object lives only in React state. Source: [`src/features/profiler/phaseA.ts`](src/features/profiler/phaseA.ts) → `extractMentionedUser()`, [`src/util/fiber.ts`](src/util/fiber.ts) → `userFromFiber()`.

| What | Spec | Where |
|------|------|-------|
| Username span (the clickable name in the message) | `[class*="username"]` | `selectors.ts` → `PROFILER_SEL.username` |
| User ID + username | React fiber walk on the username span: traverse `fiber.return` looking for `memoizedProps.user.id` (and `.username`). Confirmed at depth ~11 | `util/fiber.ts` → `userFromFiber` |
| Fallbacks | `[data-user-id]` attr → `a[href*="/users/"]` regex `\/users\/(\d{10,20})` → avatar `img[src*="/avatars/"]` regex `\/avatars\/(\d{10,20})\/` | `phaseA.ts` → `extractMentionedUser` |

If `userFromFiber()` returns null, log `Object.keys(fiber.memoizedProps)` at every depth — Discord may have moved the user object under a different prop name (e.g. `member.user` or `mention.user`). Update the test inside the while loop.

### Phase B — opening the popout & advancing to the full modal

Source: [`src/features/profiler/scrape.ts`](src/features/profiler/scrape.ts) → `scrapeOneProfile()`.

| What | Spec | Selector key |
|------|------|--------------|
| Popout root | First `[role="dialog"]` to appear after clicking the username span | `dialog` |
| "View Full Profile" button | `[aria-label="View Full Profile"]` inside the popout | `viewFullProfileBtn` |
| Full profile modal root | `[class*="user-profile-modal"]` | `profileModal` |

If the popout's button changes its `aria-label`, swap the literal string in `selectors.ts`. Note the popout itself is also a `[role="dialog"]`, so the modal selector deliberately uses the more specific `user-profile-modal` class to avoid grabbing the popout again.

### Phase B — extracting profile fields from the modal

Source: [`src/features/profiler/scrape.ts`](src/features/profiler/scrape.ts) → `extractProfileData()`.

| Field | Selector | Notes |
|-------|----------|-------|
| Display name | `[class*="displayName__"]`, excluding any class containing `Row` or `Trailing` | The wrappers `displayNameRow__` and `displayNameTrailing__` would otherwise match |
| Handle | `[class*="userTagUsername__"]` | Plain text content |
| Member-since rows | `[class*="memberSince_"]` | Two rows: `[0]` text starts with `Discord<date>`, `[1]` text is `<server name><date>` |
| Member-since wrapper | `[class*="memberSinceWrapper"]` | Used as fallback to find the section if individual rows go missing |
| Roles | `[class*="roleName_"]` | Visible label inside each role tag |
| Connections (one per platform) | `[class*="connection__"]` | Note the *trailing* `__` — `connection__9bfb9` matches but `connectionInfo__9bfb9` doesn't |
| Connection: platform | Inside a connection: `[class*="platformIcon__"]`'s `alt` attribute (strip trailing ` Logo`) | E.g. `alt="Steam Logo"` → `"Steam"` |
| Connection: handle | `[class*="accountNameText__"]` first, fall back to `[class*="accountName__"]` | Plain text |
| Connection: URL | `a[href]` inside the connection element | Optional — some platforms (Battle.net, Xbox) don't have one |
| Diagnostic | All `<h1>` and `<h2>` text → `data.raw.headings` | Always populated; check this first when fields come back null |

The trailing `_` / `__` in selectors matters: it pins the match to the leaf class and skips wrapper variants.

### React Router (in-app navigation)

Phase B uses Discord's own router to jump to each user's message rather than scrolling the virtual list (much faster). Source: [`src/util/fiber.ts`](src/util/fiber.ts) → `getDiscordHistory()`, [`src/features/profiler/navigate.ts`](src/features/profiler/navigate.ts) → `jumpToMessageLink()`.

| What | Spec |
|------|------|
| Where the singleton lives | Walk the React fiber tree from `#app-mount`, looking for any `memoizedProps.history` whose `.push` is a function |
| API used | `history.push('/channels/<guildId>/<channelId>/<messageId>')` |
| Fallback if singleton can't be found | Synthesise an anchor click — Discord's link interceptor catches same-origin `/channels/` paths |

If `getDiscordHistory()` returns null after a Discord refactor, dump every `memoizedProps` key during the fiber walk and look for a similarly-shaped object (with `push`, `replace`, `listen`). It's likely to have just moved to a different provider.

### Rate limiting

Discord caps the user-profile-fetch endpoint at roughly **60 requests/min/token**. Source: [`src/features/profiler/phaseB.ts`](src/features/profiler/phaseB.ts) — constants at the top of the file.

- Base delay of 1200ms between profiles (≈50/min — safe margin)
- One retry per user with exponential backoff (3s → 4s)
- 5 consecutive failures trigger a 30s pause (assumes rate-limit cooldown)

If you start hitting failures earlier than 100+ profiles in, increase the slider value — it sets the *floor* for the per-iteration sleep. The hard-coded `BASE_DELAY_MS` and `RL_PAUSE_MS` constants live at the top of `phaseB.ts`.

## Stopping conditions

Scroll loops stop on the first of:
- User clicks **Stop**
- `Max scroll attempts` reached
- 5 consecutive scrolls produce zero new messages → top of channel history
- (24h Counter only) A message older than 24h is encountered

Phase B also stops when:
- All harvested users have been processed
- User clicks **Stop** between profiles

## Files

- [`dist/discord-toolbox.user.js`](dist/discord-toolbox.user.js) — install target (committed)
- [`src/`](src/) — TypeScript source
- [`build.mjs`](build.mjs) — bundler script
