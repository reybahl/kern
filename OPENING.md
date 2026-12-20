# Opening documents

| Input                                     | Tab selection                                          | Folder and Quick Open                      |
| ----------------------------------------- | ------------------------------------------------------ | ------------------------------------------ |
| Cold launch with file(s)                  | Open only those paths, focus the last                  | No folder, no sibling discovery            |
| Warm file open from dialog, CLI or Finder | Reuse the exact document or add a tab                  | Keep any explicit folder                   |
| Open or replace folder                    | Keep open buffers, ranges, viewports and review drafts | Browse the selected tree plus open files   |
| Close Folder                              | Keep every tab                                         | Open Editors only                          |
| Close last loose file                     | Empty state                                            | No folder                                  |
| New without a folder                      | In-memory draft, prompt for a destination on save      | Never borrow a neighboring folder          |
| Launch without a path                     | Restore the last named tabs and selection              | Restore only an explicitly saved workspace |

The preview should keep the same scroll owner under the pointer. Document and nested scrollers keep both axes when switching tabs, toggling Source, resizing or replacing a file. Shorter content clamps to the available range. A wheel, a click followed by a navigation key, and a scroll restoration message exercise distinct paths.

## Verification on macOS

The disposable test app sent precise AppKit wheel events (including begin/change/end phases), clicks and navigation keys to its own window. It captured WKWebView pixels at a fixed position inside the preview. Checksums changed on wheel and key input and matched the saved viewport after Source/Preview, tab changes and repeated on-disk replacements. The resize check compared scroll offsets, and shrinking each page below the viewport reset the relevant axis to zero.

| Fixture                         | Starting position |  After wheel |                      After key |
| ------------------------------- | ----------------: | -----------: | -----------------------------: |
| Long page                       |                 0 |  196 px down |    909 px down after Page Down |
| Full-height layout, inner panel |                 0 |  196 px down |    873 px down after Page Down |
| Wide page                       |                 0 | 196 px right | 236 px right after Right Arrow |

The loose-file test registered one filtered, nonrecursive parent watcher and counted zero folder scans. The explicit workspace restored with one recursive watcher and one filtered external watcher. Closing the last document after Close Folder left no watchers. Cold and warm Launch Services requests reached the same isolated application process.

The suite also covers relative paths, duplicate basenames, a space and Greek character in a name, filesystem case behavior, invalid UTF-8, missing parents, new paths, read-only files, excluded symlinks, a cancelled destination picker, externally changed and removed buffers, draft reviews, and legacy comment and recovery data. File-picker selections and cancellations use fixture responses. The input tests exercise AppKit and WebKit in software. They do not measure physical trackpad hardware.
