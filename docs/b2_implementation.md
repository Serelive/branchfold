# b2 interaction implementation

Branch: `feat/intertwined-roots`. Current behavior is also documented in the [user guide](user-guide.md) and [shared editor reference](shared-editor.md).

## Completed-branch folding

[completedBranches](../web/outlineOperations.ts) computes view state on opening and confirmed append/replace imports. A branch folds only when it and every descendant are checked; unfinished descendants remain reachable. Undo of import restores the prior view. Completion, stored task data, and explicit manual expansion behavior are unchanged.

## Clipboard

[Clipboard operations](../web/clipboard.ts) validate incoming tree JSON or checklist Markdown with a 2 MB limit and insert fresh-ID copies. The [shared editor](../web/App.tsx) handles native clipboard events, writes JSON and Markdown on copy/cut, and integrates cut/paste with outline history, selection, focus, tool discovery, and explicit host saving. Pasting after a focused root reveals its parent view. Text controls retain native clipboard and undo.

Cut removes the source after clipboard writes succeed. Undo can restore it independently of paste; this is not a deferred move operation. The clipboard stores task data, not UI collapse state. Cross-application paste can fall back to Markdown when custom MIME data is unavailable.

## Validation

Validated 91 automated tests, TypeScript checks, and website/extension builds. Firefox passed real Ctrl+C/X/V/Z input, metadata preservation, native text paste, and initial folding. Its body-targeted clipboard events are routed through the focused editor control. The real VS Code webview passed dispatched clipboard-event checks and the existing save, undo, recovery, conflict, theme, and layout integration suite. VS Code physical clipboard shortcut delivery, native Fcitx5, and macOS/Windows shortcuts were not manually tested.
