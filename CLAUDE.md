# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

Obsidian Web Clipper: a browser extension (Chrome, Firefox, Safari, Edge) that clips web pages to Markdown and sends them to Obsidian.
The same source also ships a Node CLI (`obsidian-clipper`) and an environment-agnostic programmatic API (`obsidian-clipper/api`).
This checkout is a personal fork of `obsidianmd/obsidian-clipper`.

## Commands

```bash
npm run dev                 # webpack watch, Chrome -> dev/
npm run dev:firefox         # -> dev_firefox/
npm run dev:safari          # -> dev_safari/
npm run build               # production build of all three browsers
npm run build:chrome        # -> dist/ (also build:firefox -> dist_firefox/, build:safari -> dist_safari/)
npm run build:cli           # esbuild -> dist/cli.cjs
npm run build:api           # esbuild -> dist/api.mjs
npm test                    # vitest run
npm run test:watch
npx vitest run src/utils/filters.test.ts          # single file
npx vitest run src/utils/filters.test.ts -t "name" # single test by name
npx tsc --noEmit            # typecheck (no npm script for it)
```

- Production builds also write `builds/obsidian-web-clipper-<version>-<browser>.zip`.
- There is no lint script. `.eslintrc.json` exists but eslint is not a dependency.
- Load the unpacked extension from `dev/` or `dist/` (Chromium) or `dev_firefox/manifest.json` (Firefox). Safari runs through the Xcode project in `xcode/`.
- `UPDATE_FIXTURES=1 npx vitest run src/utils/template-integration.test.ts` regenerates the expected Markdown in `src/utils/fixtures/expected/`.
- `npm run defuddle-dev` rewrites `package.json` to use a sibling checkout at `../defuddle` and runs `npm install`. `npm run defuddle-prod` reverts it. Do not commit the dev state.

### Locales

- `src/_locales/en/messages.json` is the source of truth.
- `npm run update-locales` machine-translates missing strings into every locale and sorts keys. `npm run add-locale <code>` adds a locale. Both need `OPENAI_API_KEY` in `.env`.
- `npm run check-strings` reports unused strings.

### Release

Order matters: `./scripts/bump-version.sh <version>` -> `./scripts/generate-changelog.sh` -> `npm run build` -> commit -> tag -> `npm run release` (or `release:<store>`, `-- --dry-run` to validate only).
The version lives in `package.json`, the three manifests and the Xcode project. `bump-version.sh` updates all of them, so never edit one by hand.
`changelogs/` is generated and gitignored.
Details and required credentials are in `scripts/readme.md`.

## Architecture

### One source tree, three build targets

| Target | Bundler | Entry | Environment |
| --- | --- | --- | --- |
| Extension | webpack (`webpack.config.js`) | 11 entries, see below | Browser, `webextension-polyfill` |
| CLI | esbuild (`scripts/build-cli.mjs`) | `src/cli.ts` | Node 18+, `linkedom` supplies the DOM |
| API | esbuild (`scripts/build-api.mjs`) | `src/api.ts` | Neutral, caller passes a `DocumentParser` |

The CLI and API builds alias `webextension-polyfill` to `src/utils/cli-stubs.ts`, which also stubs the settings exports of `storage-utils`.
Consequence: `src/api.ts`, `src/utils/shared.ts` and anything they import must not touch browser APIs, extension storage or browser globals.
Browser-dependent behavior is injected through parameters (see `createAsyncResolver` and `createSelectorProcessor` in `src/api.ts`).
When `Settings` in `src/types/types.ts` gains a field, update the stub in `cli-stubs.ts` too.

`BROWSER=chrome|firefox|safari` selects which `src/manifest.<browser>.json` is copied to `manifest.json`.
Edge ships the Chrome build.

### Extension contexts

- `src/content-loader.ts` is the only declaratively injected content script. It is kept tiny: it asks the background whether the URL has stored highlights.
- `src/content.ts` is the full content script. The background injects it on demand with `scripting.executeScript` (`ensureContentScriptLoaded`, `forceInjectContentScript`, `loadContentScriptForHighlights`).
- `src/background.ts` is the hub. It routes `runtime` messages by an `action` string, owns context menus, commands, per-tab highlighter/reader state and the side panel.
- `src/core/*.ts` are the entry points for extension pages: `popup.ts` (also used by `side-panel.html` and the in-page iframe), `settings.ts`, `highlights.ts`, `reader-view.ts`.
- `src/managers/` holds the logic behind those pages (templates, settings sections, interpreter, property types, highlights).
- `src/utils/` holds everything else and is where most tests live.

Messages are untyped `{ action: string, ... }` objects.
Adding an action means adding a branch in `background.ts` and/or `content.ts`, and for async replies in `background.ts`, adding it to the list near the end of the listener that returns `true` to keep the channel open.

Browser differences to keep in mind: only Chrome has `sidePanel`; Firefox uses `background.scripts` instead of a service worker; Safari is wrapped by the Xcode project and has its own stylesheet and manifest.
Use `src/utils/browser-detection.ts` rather than ad-hoc user agent checks.

### Clip pipeline

1. Popup asks the content script for `getPageContent`. The content script runs Defuddle on the page (after `flatten-shadow-dom`).
2. `src/utils/content-extractor.ts` turns the response into template variables through `buildVariables` in `shared.ts`, adding highlights, selection, schema.org data and meta tags.
3. `src/utils/template-compiler.ts` renders the template with the `knap` engine.
4. `src/utils/obsidian-note-creator.ts` builds frontmatter and hands the note to Obsidian through an `obsidian://` URI, clipboard or file save.

The CLI and API run steps 2-3 with the same `shared.ts` and `template-compiler.ts` code, which is why those modules stay pure.

### Template engine

- Variables are stored with the braces as part of the key: `variables['{{title}}']`. `src/utils/resolver.ts` handles lookup, nested paths, literals and `schema:` shorthand.
- Variable kinds each have a processor in `src/utils/variables/`: `simple`, `selector` / `selectorHtml` (round-trips to the content script by `tabId`), `schema`, `prompt` and `model`.
- Prompt and model expressions are deferred during compilation and filled in later by the interpreter (`src/utils/interpreter.ts`), which calls the configured LLM provider.
- Filters come from `knap` (`standardFilters`, `htmlFilters`). `src/utils/filters.ts` only adds the Clipper-specific ones: `markdown` (`filters/markdown.ts`, Defuddle-based) and a URL-aware `fragment_link`. New general-purpose filters belong upstream in `knap`, not here.
- The template editor (`template-editor.ts`, `template-completions.ts`, `*-pairs.ts`) is built on CodeMirror 6.

### Storage and settings

`src/utils/storage-utils.ts` exports a mutable `generalSettings` singleton backed by `browser.storage`.
Call `loadSettings()` before reading it in a new context.
Templates are compressed with `lz-string` before storage.
Highlights live in `storage.local` under `highlights`, keyed by normalized URL (`url-utils.ts`).

### Other facts that are easy to miss

- `DEBUG_MODE` is a compile-time global (webpack `DefinePlugin`, esbuild `define`, vitest `define`). It is `false` in production, tests, CLI and API. `debugLog` output only appears in dev builds after calling `toggleDebug()` in the console.
- `providers.json` at the repo root is fetched at runtime from the upstream repo's `main` branch on GitHub (`PROVIDERS_URL` in `managers/interpreter-settings.ts`). Editing it in this fork has no effect on a running extension.
- `webpack.config.js` aliases `./utils/browser-polyfill` to the minified polyfill, so always import `browser` from `utils/browser-polyfill`, never from `webextension-polyfill` directly.

## Tests

- Vitest with `globals: true`. Tests are co-located as `src/**/*.test.ts`.
- `webextension-polyfill` is aliased to `src/utils/__mocks__/webextension-polyfill.ts`.
- The default environment is Node. Files that need a DOM opt in with `// @vitest-environment jsdom` on the first line.
- `template-integration.test.ts` is fixture-driven: each `fixtures/templates/<name>.html` + `<name>.json` pair is rendered and compared with `fixtures/expected/<name>.md`. Time is frozen so `{{date}}` is stable.

## Conventions

- Tabs for indentation, single quotes, semicolons (`.editorconfig`).
- User-facing strings go through `getMessage` from `utils/i18n.ts` with a key in `src/_locales/en/messages.json`. Do not hardcode UI text.
- User documentation lives in the separate `obsidianmd/obsidian-help` repo, not here.
