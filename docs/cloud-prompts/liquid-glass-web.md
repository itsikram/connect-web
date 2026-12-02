# Cloud prompt — Liquid Glass theme for the web app (repo: itsikram/connect-web)

Start the cloud session on repository `itsikram/connect-web`, base branch `main`. Paste everything below the line.

---

Apply the iOS "Liquid Glass" design language to every page of this React web app, in both dark and light mode, on desktop and mobile widths. Work on a new branch `claude/liquid-glass-theme` cut from `main`, commit in reviewable chunks, push it, and open a pull request.

**Never push to `main` and never merge the PR: every push to `main` auto-deploys to the live site.**

## How the project is set up

- Create React App (`react-scripts` 5), React 18, Bootstrap 5, SCSS, Tailwind 4, framer-motion. Font Awesome is vendored in `src/assets/fontawesome/`.
- Global stylesheets are imported in `src/index.js` / `src/App.js` in this order: `no-select.css`, `App.css`, bootstrap, fontawesome, `style.scss` (the big one), `auth.css`, `video-call.css`, nprogress, `portfolio.scss`, `ui-polish.css`, `shell-polish.css`. `ui-polish.css` and `shell-polish.css` are the "loaded last" polish layers and already define `--ui-*` tokens.
- Dark/light is driven by `src/utils/applyThemeMode.js`: it sets `data-theme="dark|light"` on `<html>` and `<body>`, follows `prefers-color-scheme` in "default" mode, and sets `<meta name="theme-color">` from `THEME_BAR_COLORS`.
- Pages are in `src/pages/` (~116 files); shared UI in `src/components/` and `src/partials/`, many with their own `.css`.

## Design spec (keep it consistent with the mobile app)

Use these as CSS custom properties, scoped per `[data-theme="dark"]` / `[data-theme="light"]`:

- Glass surface: dark `rgba(30,31,32,0.55)`, light `rgba(255,255,255,0.60)`; stronger variant for sheets/modals (~0.75).
- Backdrop: `backdrop-filter: blur(24px) saturate(180%)` (with `-webkit-` prefix).
- Border: 1px hairline, dark `rgba(255,255,255,0.12)`, light `rgba(0,0,0,0.08)`; plus an inset top highlight (`inset 0 1px 0 rgba(255,255,255,0.18)` dark / `0.7` light).
- Shadow: soft and wide (`0 8px 32px rgba(0,0,0,0.25)` dark, `0.08` light).
- Radii: pills/chips fully rounded, buttons 14px, cards 20px, sheets/modals 28px.
- Keep the existing brand accent (`--ui-accent: #00d4ff`) for active states and focus rings.

## What to do

1. **Add a token + utility layer.** Create `src/assets/css/liquid-glass.css` and import it last (after `shell-polish.css`). Define the tokens above and utility classes: `.glass`, `.glass-strong`, `.glass-lite` (tint + hairline, no blur), `.glass-pill`, `.glass-btn`, `.glass-input`. Give the page body a subtle themed gradient background so glass has something to refract.
2. **Restyle the shell:** top header/navbar, left and right sidebars, mobile bottom nav, dropdowns/menus, search, notifications panel, sticky chat boxes and the chat footer/composer, modals (Bootstrap `.modal-content`, custom dialogs like `ConfirmLogoutDialog`), toasts, tooltips/popovers, tabs and segmented controls, form inputs and buttons. Headers/nav should float over content with content scrolling underneath, with correct padding so nothing is hidden.
3. **Then go page by page through `src/pages/`** (auth/sign-up, feed/home, profile, friends, messages, notifications, settings, stories, reels/video, groups, games incl. `ludo`, portfolio, etc.) and their components' CSS, replacing flat opaque panels with the glass classes/tokens. Prefer editing the owning component CSS / `style.scss` over adding `!important` overrides; where an override layer is unavoidable, keep it in `liquid-glass.css` grouped by area.
4. **Motion:** subtle press scale and modal/sheet spring using framer-motion or CSS transitions already in the project.

## Constraints

- **Fallbacks:** `@supports not ((backdrop-filter: blur(1px)) or (-webkit-backdrop-filter: blur(1px)))` → solid themed colours. Honour `prefers-reduced-transparency: reduce` (solid) and `prefers-reduced-motion: reduce` (no springs). Text contrast WCAG AA on every glass surface in both themes; keep visible focus rings.
- **Performance:** `backdrop-filter` is expensive. Use real blur only for chrome (header, nav, sidebars, modals, menus, composer). Repeated items in long scrolling lists (feed posts, comments, chat messages, list rows) get `.glass-lite` (no blur).
- **Video calls / screen share:** don't blur or overlay the video stage (`video-call.css`, `CallScreen`, `ScreenShare`, `MinimizedCallBar`). Restyle only the control bar and overlays.
- Update `THEME_BAR_COLORS` in `applyThemeMode.js` if the header colour changes, so the phone status bar still matches the header.
- Don't edit vendored files (`bootstrap.min.css`, anything in `src/assets/fontawesome/`). Don't change behaviour, routes, API/socket code or text — visual change only. Don't commit secrets or build output.

## Checks before opening the PR

- Build into a temporary folder, never into `build/`: `BUILD_PATH=/tmp/connect-web-build NODE_OPTIONS=--max-old-space-size=4096 CI=false npx react-scripts build` must succeed.
- `CI=true npx react-scripts test --watchAll=false` passes.
- If a headless Chromium is available, serve the temp build and screenshot key pages (sign-in, feed, profile, messages with a chat box open, settings, a modal) at 375px and 1280px wide in both `data-theme` values; attach them to the PR. Logged-in pages may need a fake session in `localStorage`; if you can't get past login, say so rather than guessing.

## PR description

List the tokens and utility classes, the files changed grouped by area, the fallbacks, anything deliberately left unstyled and why, and which pages you could not verify visually.
