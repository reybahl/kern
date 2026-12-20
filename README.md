# Kern

Kern is a local Markdown editor, live plan reader and artifact viewer for macOS. Open your project folder, write in plain text and review what an agent changes on disk. There’s no account, document database, telemetry or runtime dependency on a server.

## Run and package

Install Bun, stable Rust and the Xcode Command Line Tools. From the repository root run

```sh
bun install --frozen-lockfile
bun run desktop
```

Build the application with `bun tauri build`, or run the three steps separately.

```sh
bun run build
cargo build --release
bun tauri bundle --bundles app
```

The ad-hoc signed local build is at `target/release/bundle/macos/Kern.app`. Use ⌘O for one or more files or ⌥⌘O to browse a folder. Earlier starter files remain in `~/Library/Application Support/app.kern.writer/Notebook`. The browser preview from `bun run dev` uses local browser storage and imports copies of files. Use the desktop build for live disk access and the CLI.

## Open from your terminal

Move Kern.app to its permanent location before installing the launcher. In the desktop app, press ⌘K and choose **Install kern CLI**. This creates `~/.local/bin/kern` as a symlink to the running executable and leaves existing unrelated files alone. Put `~/.local/bin` on your PATH.

For a manual install with Kern.app in Applications, run

```sh
mkdir -p "$HOME/.local/bin"
ln -s "/Applications/Kern.app/Contents/MacOS/kern" "$HOME/.local/bin/kern"
export PATH="$HOME/.local/bin:$PATH"
```

Keep the export in your shell profile for future terminals. The symlink launches the app directly, so the first process stays attached to that terminal. Subsequent commands forward their paths and exit.

```sh
kern                         # focus Kern or restore the last workspace and file
kern .                       # browse the current folder
kern ./plans/migration.md    # open or focus a tab
kern "~/Drafts/New post.md"  # bind a fresh buffer if the parent directory exists
kern ./reports/results.csv
```

Paths resolve from the calling shell. An absent file with a supplied path is created on edit or explicit save. A second invocation uses the existing window. Middle-click a tab to close it.

### File and folder scope

Open File, Finder’s Open With, and `kern file.md` open individual documents. With no folder selected the sidebar shows Open Editors. Quick Open includes those documents and any explicit folder tree. A file launch starts without restoring a previous folder. With Kern running, file opens leave the current tree alone. **Close Folder** in the palette removes the tree and keeps the tabs. The [transition table](./OPENING.md) describes each case.

Kern saves workspace and open document paths in `session-v2.json` in its app configuration directory. An older `folder.txt` can describe an inferred parent, so it is used only as a recovery hint. To resume an old tree, use Open Folder once. An ordinary launch restores the new session. Blank loose drafts stay in memory until you choose their destination. A cancelled save retains the draft. The save dialog requires a new name, and it never replaces an existing file.

## Drafts, closing and recovery

⌘N opens an empty buffer. Close it untouched and nothing appears on disk. In a folder the first edit, explicit save or rename creates the file. In file-only mode, ⌘S opens a destination picker. Closing an unsaved draft without a path gives you **Save** (Return), **Don’t Save** (⌘D) and **Cancel** (Escape). Cancelling the picker keeps the draft open. Discarded text cannot be reopened with ⇧⌘T.

File renames preserve the extension and move the review notes. Closing a named tab saves edits and keeps lightweight history for ⇧⌘T across folders in the session. A save failure, unresolved conflict or unfinished comment keeps the tab available.

**Drop images** into the Markdown editor in Write or Split. Kern copies PNG, JPEG, GIF, WebP and SVG files into an `assets` folder beside the note and inserts relative Markdown image links. Split and Read display the images. If the draft has no path, choose where to save it first. Undo removes the links and leaves the image files in place.

**Delete a file** from the sidebar’s trash button, the ••• menu, ⇧⌘⌫ or the command palette. The confirmation opens on Cancel. Confirming saves any pending edits first. If the expected file has changed underneath Kern the move stops.

**Undo** returns the file and its saved review comments. For older deletions, press ⌘K and choose **Restore deleted file…** to search known recovery locations. Restore refuses to overwrite a file or sidecar already at that name. Rename the other file first if you need both copies.

Recovery data is kept in the workspace’s `.kern/trash/` directory until restored. It stays there across restarts and takes disk space. Ignore that directory in version control to keep deleted content out of commits. Files removed in Finder or by an agent follow the external-change flow and do not go through Kern’s Trash.

## Write and review

| Format            | Workspace                                                                                                                                                                           |
| ----------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `.md`             | Write, Split and Read. Check tasks, collapse `##` sections and jump from the outline.                                                                                               |
| `.html`, `.svg`   | Isolated live preview and editable Source. Local layout, inline CSS and embedded data images work offline.                                                                          |
| `.diff`, `.patch` | Unified diff cards and a changed-file list. Focus the list and use J/K or ↓/↑.                                                                                                      |
| `.csv`            | Windowed rows, sticky header, quoted fields and right-aligned numbers.                                                                                                              |
| `.json`           | Expand objects and arrays. Search keys and values, then copy a JSON value or its path.                                                                                              |
| `mermaid` fences  | Local diagrams with a Source toggle. Flowcharts, state, sequence, class and ER diagrams use the lightweight Beautiful Mermaid renderer. Unsupported diagrams can be read as source. |

**Review a plan.** Select text and choose Comment or press ⇧⌘M at the cursor or on a reading block. Save with ⌘Return. Click the quotation to jump back, or fold, resolve, reopen and delete notes in the margin. The feedback pill and **Copy Comments as Agent Feedback** in ⌘K copy only unresolved notes, in source order, with the relative file path, section and quotation.

Reviews live in `.kern/comments/<sha256-of-relative-path>.json` under the original metadata root. For a new review this is the explicit workspace that contained the file when opened, or the parent of a loose file. Kern checks exact legacy sidecar paths up the file’s ancestry before choosing a new location. It keeps that binding across folder changes. Multiple matches require choosing the intended folder explicitly. Review operations never write to the reviewed file. Known recovery roots stay in the session so changing folders does not hide prior Trash entries. No sidecars or recovery files are moved on a mode change. Add `.kern/comments/` to your project’s ignore file if feedback should stay local. Matching is based on quotation and nearest offset, so extensive rewrites can require checking the anchor.

**Publish.** Copy writes styled HTML and plain text to the clipboard. The adjacent menu offers HTML source or original Markdown. A code card copies just its code. Add a caption after the fence language, such as `typescript retry.ts`. A diff fence or raw patch starting with `diff --git` becomes a unified diff. Local images remain local and are omitted from rich exports.

## Themes

Choose the theme name at the bottom of the sidebar or **Switch Theme** in ⌘K. Arrow keys preview the entire workspace, Return commits and Escape restores the saved choice. System follows macOS and switches between Warm Paper and Carbon Black. ⇧⌘D remembers your last explicit light and dark choices. Carbon Black uses `#000000` across the canvas, file sidebar and chrome with cool syntax and mint highlights.

| Theme            | Appearance        | Shiki                |
| ---------------- | ----------------- | -------------------- |
| Warm Paper       | Light ivory       | vitesse-light        |
| Deep Ink         | Dark charcoal     | vesper               |
| Solar Cream      | Light sepia       | solarized-light      |
| Nord             | Dark slate        | nord                 |
| Tokyo Night      | Dark indigo       | tokyo-night          |
| Catppuccin Latte | Light lavender    | catppuccin-latte     |
| Carbon Black     | True black        | poimandres           |
| Pine             | Dark forest green | everforest-dark      |
| Porcelain        | Cool white        | github-light-default |
| Rosé Pine        | Dark violet       | rose-pine            |

## Adjust the layout

Drag the inner edge of the file sidebar, outline, review panel or changed-file list. In Split, drag the middle divider. The review panel moves below the document in narrow windows and resizes from its top edge. Kern remembers widths, the split ratio and the compact review height separately. A smaller window temporarily limits the available range.

Double-click a divider or focus it and press Return to reset it. Escape cancels a drag. Use the arrow keys to adjust the focused divider by 8 pixels, Option for 1 pixel or Shift for 32 pixels. Home and End move to the limits.

## Keyboard

| Shortcut                  | Action                                                          |
| ------------------------- | --------------------------------------------------------------- |
| ⌘K / ⌘P                   | Search commands and files / quick open                          |
| ⌘O / ⌥⌘O                  | Open file / folder                                              |
| ⌘N / ⇧⌘N                  | New draft / choose War Story Post, RFC / Plan or Technical Note |
| ⌘S / ⇧⌘R                  | Save / rename current file                                      |
| ⌘W / ⇧⌘T                  | Close active tab / reopen the last closed tab                   |
| ⇧⌘⌫                       | Confirm deletion of the current file                            |
| ⇧⌘[ / ⇧⌘]                 | Previous / next tab                                             |
| Ctrl+Tab / Ctrl+Shift+Tab | Next / previous tab                                             |
| ⌘\\                       | Toggle sidebar                                                  |
| ⌘E                        | Cycle Write, Split and Read or switch Preview and Source        |
| ⇧⌘O                       | Toggle the outline. Use ↑, ↓ and Return to jump                 |
| ⇧⌘F / ⇧⌘D                 | Toggle focus / switch between light and dark defaults           |
| ⇧⌘M                       | Add a review comment                                            |
| ⌘Return / Escape          | Save / cancel the comment                                       |
| ⇧⌘C                       | Choose Rich Text, HTML or Markdown. Other formats copy source   |
| ⌘, / ⌘/                   | Preferences / shortcut reference                                |
| Tab / ⇧Tab                | Indent / outdent lines in the editor                            |
| ⌥↑ / ⌥↓                   | Move current line or selected lines                             |
| Return                    | Continue a list or exit an empty list item                      |
| Tab, Space, Return        | Navigate reader controls, check tasks and collapse sections     |
| ← / →                     | Adjust the focused split divider                                |
| J / K                     | Next / previous file in a focused diff                          |
| ↑ / ↓, Return, Escape     | Navigate, choose and dismiss palette items                      |

### Editor shortcuts

These work in Write and in the source pane of Split. Select text to wrap or unwrap it. With an empty selection, insert paired delimiters and type between them. Press the same shortcut at the closing delimiter to continue writing outside the emphasis. Undo and redo belong to each open file. Loading an external revision resets that file’s history.

| Shortcut        | Action                                   |
| --------------- | ---------------------------------------- |
| ⌘Z / ⇧⌘Z        | Undo / redo (also Ctrl+Y)                |
| ⌘B / ⌘I / ⇧⌘X   | Bold / italic / strikethrough            |
| ⇧⌘K             | Insert a link and select its destination |
| ⇧⌘E / ⌥⌘C       | Inline code / fenced code block          |
| ⌘1–6 / ⌘0       | Heading level / paragraph                |
| ⇧⌘7 / ⇧⌘8 / ⇧⌘9 | Numbered, bulleted or task list          |
| ⇧⌘Return        | Toggle task completion                   |
| ⇧⌘.             | Block quote                              |
| ⌘D              | Duplicate current or selected lines      |

## Implementation

- Rust manages the single-instance launch queue, watches only the explicit folder recursively, filters nonrecursive parent watches to the exact open files elsewhere with native `notify` events and handles disk I/O. The browser skips symlinks, hidden entries and common build directories. Saves sync a same-directory temporary file, check the saved bytes, atomically replace the destination and sync the directory. New-file writes refuse to clobber. An independent writer can still race the final comparison and rename.
- SolidJS keeps text, caret and scroll data for open files. Clean buffers follow external edits. Conflicts pause saving. **Save a copy** preserves the draft. **Use disk version** discards local changes.
- Markdown boundary scanning runs after input. Only changed blocks enter the Markdown grammar. The build packs precompiled language patterns into lazy modules. The Shiki worker reconstructs them on demand and prepares ten token palettes at once, so previewing another theme requires no new highlighting. Viewer modules and diagram layout load on demand. Inactive tabs retain no preview trees.
- HTML and SVG are sanitized and double-buffered in an opaque `sandbox="allow-scripts"` frame. A restrictive CSP admits only Kern’s hash-pinned helper for scroll restoration and a small set of keyboard navigation shortcuts. Artifact scripts, external resources, navigation links, forms, filesystem access and application commands are unavailable. Use Source for JavaScript-dependent artifacts.

## Verification

The required code-quality gate is `bun run checks`. It runs Oxfmt formatting checks,
zero-warning type-aware Oxlint (including Solid reactivity), Stylelint, strict
TypeScript across application code, the preview helper, tests, tooling and
benchmarks, unit tests, Rust formatting, Clippy for all targets/features, Rust
tests and a production build. CI runs this same command on macOS. Browser and
native integration suites below remain separate from the noninteractive gate.
The gate builds frontend assets before compiling Tauri, so it also works in a
fresh checkout without `dist/`. For standalone Rust checks, run `bun run build` first.

```sh
bun run format       # format source and regenerate CSS types / preview CSP hashes
bun run lint:fix     # apply safe lint fixes; remaining errors still fail
bun run typecheck   # includes a stale CSS-module declaration check
bun run checks      # required before shipping
```

TypeScript additionally checks unchecked indexing, exact optional properties,
implicit returns, unused code and import boundaries. Unsafe `any` flow, missing
promise handling and non-null assertions fail linting. Intentional numeric
labels and empty-string fallbacks are allowed; mutable Solid/DOM state is not
treated as immutable by the unnecessary-condition rule. Oxlint uses the Rust-based
`tsrs` backend for type-aware linting and runs Solid's official framework rules
through its JS plugin API; there is no ESLint runner or Prettier dependency.
Required peer packages are explicit dependencies; `bunfig.toml` disables automatic
peer installation so Solid's optional legacy linter is not pulled back in.
Toolchain guard tests exercise the real configs: unsafe data, bad promises and
broken Solid reactivity must fail, while valid code and formatted source must pass.
Stylelint checks CSS
correctness and duplicate selectors without forcing unrelated components into
a global specificity order. Generated output, notebook content and local
`.kern/` metadata are excluded from source formatting. Native benchmark helpers
compile with warnings treated as errors.

`src/main.tsx` only mounts the application. `App.tsx` owns workspace orchestration;
`DocumentBlock.tsx` owns keyed Markdown block rendering and `FileDialogs.tsx`
owns file-lifecycle dialogs. Pure data validation
lives in `src/lib/notes.ts`, `src/lib/json.ts` and `src/viewers/messages.ts`, away
from reactive state and platform I/O. The sandbox helper remains a standalone
JavaScript asset, with strict JSDoc typechecking and synchronized hash-pinned CSPs.

```sh
bun run test
cargo test --release
bun run build
bun run check:keys
bun run check:v2
bun run check:ux
bun run check:craft
bun run check:shortcuts
bun run check:native
bun run bench
```

The keyboard, shortcut, v2, craft and UX checks use disposable local Chrome profiles. The craft suite checks dock and sidebar sizing, reading position through reflow, multi-pane jumps, review focus, theme contrast and closing the last Split tab. The UX suite exercises the file lifecycle, comment drafts, selection and scroll restoration, save errors, conflicting writes, dialog cancellation, small windows, mouse dragging and all 17 syntax grammars. The native suite launches a separate benchmark instance with 20 temporary files, each containing 10,000 whitespace-delimited words, 25 TypeScript fences and 10 diffs. Keep its window visible so WebKit schedules frames. The suite rebuilds production assets afterward. Results are in `bench/results/raw.json` and `table.json`. Use `bun run bench --reuse` for the same benchmark executable or `bun run bench --reuse --native-only` to check routing, comments and artifact reloads independently of frame scheduling. Missed budgets and failed integration checks return nonzero.

The macOS `check:native` command uses its own application identity and disposable folders. It sends AppKit wheel and keyboard events through a test window, hashes visible WKWebView snapshot pixels, and checks scrolling and restoration on long, nested and wide documents. The opening suite covers both CLI and Launch Services plus injected picker results including cancellation. It does not operate a physical trackpad or click the system file dialogs. Re-run the same test executable with `bun run check:native --reuse`.

### Previous UX build · Apple M3 Pro · macOS 26.6.2

Observed on the UX release at a 60 Hz callback cadence. The benchmark exits nonzero because some budgets remain unmet.

| Measurement                               |                  Observed |      Budget |
| ----------------------------------------- | ------------------------: | ----------: |
| Process launch to editor focus            |                 668.44 ms |     <250 ms |
| Keydown to next frame callback, p50 / p99 |                 4 / 15 ms | <8 / <16 ms |
| Cached tab restore, mean / p99            |               0.25 / 3 ms |       <2 ms |
| Scroll                                    |         60.0 fps, 0 drops |     0 drops |
| Split divider resize                      | 60.0 fps, 1 inferred drop |     0 drops |
| Idle CPU, process group                   |                     5.00% |       <0.5% |
| Total RSS, 1 / 20 tabs                    |       255.06 / 270.78 MiB |    <100 MiB |
| Peak sampled WebContent RSS               |                139.27 MiB |     <80 MiB |
| Peak sampled total RSS                    |                317.03 MiB |    <100 MiB |
| Release executable                        |                   5.86 MB |      <15 MB |

Cold and forwarded file launches, duplicate-tab prevention, fresh buffers, directory routing and the review lifecycle passed. Native deletion tests used a disposable folder and verified that cancelling preserved the file and restoring brought back its last edit and saved comment. The Markdown anchor moved 0 px after replacement. Checkbox writes, dirty-buffer conflicts and live replacements of HTML, SVG, CSV, JSON, diff and patch documents passed the native checks.

Earlier runs stalled while waiting for animation frames after the idle test. The suite now groups frame measurements before the idle sample and disables background throttling in the instrumented WebView only. At the ready signal the editor had DOM focus and WebKit still reported the document as hidden. The launch measurement cannot establish first visible paint. Treat comparisons with the original run cautiously because the measurement order changed.

On this run about 278 ms elapsed before the Rust entry point. The page reported 135 ms through editor focus, including 64 ms for the app mount and file open. Times vary with OS and WebKit state. The slowest switches restored the scrolled editor. The 17-language regression test checks both token output and reuse of unchanged code cards.

The launch timer runs from process spawn to a focused Write editor’s IPC report, without flushing OS caches. Input uses 100 synthetic keydowns with actual text insertion and stops at the next animation-frame callback. This is a pre-paint proxy. Physical glyph presentation and Dock bounce are unmeasured.

Restore covers 100 cached Write switches with the outline hidden, excluding paint and palette navigation. WebKit rounds short timings to milliseconds. Scroll and split resize each run for 120 frames. Drops are estimated from intervals relative to the observed refresh period. Native window-edge dragging and 120 Hz need separate verification.

The memory figures cover the 10,000-word benchmark through the idle sample. The subsequent routing and recovery tests open extra artifacts and are recorded separately in the raw log. RSS is sampled at phase boundaries using macOS `ps`. Total includes the app and newly observed WebContent, GPU and Networking processes and can double-count shared pages. CPU comes from cumulative process time over five seconds starting three seconds after editing. Third-party publishing destinations and native file picker interaction require manual checks.
