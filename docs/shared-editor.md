# Shared task editor

Branchfold uses the same task editor in the browser and VS Code. Markdown and version-1 JSON imports produce the same working tree. The [version-2 review](archive/b1_v2_review.md) established this workflow; the accepted [version-3 re-review](archive/b1_v3_review-r1.md) adds tool annotations.

## Import and export

Import copies checklist tasks, their first-paragraph labels, completion, order, and ancestry. Headings, separate notes, ordinary lists, and code examples are omitted. Inline links and formatting remain literal title text. Imports offer append or replace, preview, cancellation, and undo. Appended tasks receive fresh internal IDs. Directory guides, ancestor titles, and leaf drawings start enabled.

Markdown export writes standard checklist lines with two-space nesting. Titles are escaped to preserve literal punctuation, whitespace, and Unicode. Recognized tool annotations are emitted separately. JSON backups retain the complete working tree, including tool labels. Neither format requires metadata on ordinary tasks.

The browser imports once into an independent tree stored locally. Export downloads a new file. Importing establishes no live connection to the original source.

## Suggested tools

A task can name a tool where work may continue:

```markdown
- [ ] Review the plan <!--branchfold:{"tool":"ChatGPT"}-->
- [ ] Edit the prototype <!--branchfold:{"tool":"VS Code"}-->
```

The comment is inert metadata. It creates a labeled badge, without launching a tool or transmitting task content. Each task owns its annotation; descendants do not inherit it. Tool labels remain visible on completed tasks.

Use **+ Tool** beside +Next/+Child to open a local rounded panel centered vertically beside the button. Choices use the same colored tags as task badges; select any number. The panel follows scrolling and stays within the viewport. **Create**, at the end of the choices, reveals a name field; **Add** adds the name to the reusable list and selects it; **Apply** assigns the selections. Unselect all tools and Apply to clear assignments. Assignment changes participate in outline undo; Cancel, Escape, or clicking outside leaves assignments unchanged. Escape returns focus to + Tool. The title editor shows only the task title. The visible ↗ button beside + Tool focuses the subtree.

Settings contains an editable tool list, seeded with VSCode, Obsidian, Notion, and ChatGPT. Opening a tree or confirming an import discovers its tool names; creation adds names immediately. Names are deduplicated case-insensitively. Automatic ordering counts task assignments across the current tree, with stable ties. The list uses the same colored tags and Create entry as + Tool. Click a tag to rename it; use its arrows to reorder or × to remove it from the list. Name inputs appear only during editing or creation. Manual changes preserve list order; **Rank by frequency** restores automatic ordering. List preferences persist separately per host and do not rename or remove existing task assignments. Imported assigned names can reappear in the list when their tree opens again.

One trailing annotation in the task's first paragraph is recognized, outside inline code. The object contains either a nonempty string `tool` field (compatible with existing files), or a nonempty `tools` array of names, for example `<!--branchfold:{"tools":["ChatGPT","Notion"]}-->`. Export uses `tool` for one assignment and `tools` for several. Surrounding name whitespace is trimmed; comment delimiters and control characters are rejected. Unknown fields in valid annotations are retained alongside tools and deadlines. Malformed, duplicate, and literal examples remain visible title content. Export escapes that literal content so subsequent imports preserve it.

A deterministic mapping of the trimmed, Unicode-normalized, case-insensitive name selects one of six macaron color families. Light and dark themes use corresponding readable foreground/background pairs. Different tools may share a palette color; the badge text identifies the tool. Long labels truncate visually and expose their full name on hover. Tool labels survive JSON backups, Markdown saves, structural edits, completion, and draft recovery.

## Editing and display

Selection, title editing, subtree focus, and dragging remain distinct. Opening or importing a tree folds checked branches only when all descendants are checked, without modifying the saved data. Opening or importing a tree selects its first unfinished leaf in depth-first document order, even under a completed ancestor. If none exists, selection falls back to the first root; an empty tree has no selection. Editing Enter creates a sibling; Tab/Shift+Tab indent/outdent. Navigation Enter edits; B/C create a sibling/child. Ctrl+Left outdents and Ctrl+Right indents the selected task, including when a row control has focus. Title editing retains native Ctrl+Left/Right text navigation. Existing IME composition guards remain active. Moves work by keyboard and drag, with cycle rejection and session undo/redo.

Leaf handle clicks toggle completion; branch clicks fold/unfold. Long-press previews subtree completion; release confirms, while movement cancels the preview and starts dragging. Checking cascades to descendants; unchecking changes only the selected task. Opening a folded branch reveals the first unchecked leaf's ancestor path, collapses preceding branches, and expands later branches in that subtree. If all leaves are checked, it shows immediate children.

The sliding action tray offers a deadline picker, deadline removal, Delete cell, and Delete subtree. Delete cell promotes children in place. Subtree deletion confirms when descendants exist; undo restores either operation. In navigation, Backspace directly deletes the selected subtree. In title editing, a Backspace press that starts with text only erases text; a new press on an empty title can remove the task. Held text deletion removes three graphemes per repeat.

Expandable handles use sharp 18 × 3 px bars rotating around the handle center. **Unchecked branch bars (A) defaults off; Expanded branch bars (B) defaults on.**

| A | B | Bars |
| --- | --- | --- |
| On | On | All parents; animated horizontal below when folded, vertical right when expanded |
| On | Off | Folded parents only; vertical right, instant appearance/disappearance |
| Off | On | Checked parents only; animated |
| Off | Off | None |

The Settings drawer starts closed. It groups appearance, tree display, and import/export. Dark mode and Chinese mode start off and persist separately from tasks. Chinese mode translates controls without changing task content. The shared palette explicitly styles the body to avoid inheriting VS Code's foreground color.

## VS Code saves and recovery

Opening a document imports its structured tree. Edits remain in the working tree until **Save document** or Ctrl/Cmd+S. Deadline-only saves patch the source metadata and retain unstructured content. Other tree edits replace the selected file with checklist Markdown, intentionally omitting unstructured content. VS Code retains the original document in native undo; encoding and line endings follow the document.

Clean views refresh after source edits. Dirty views retain their work and report a conflict. Reload requires a discard choice. Saves compare source/version and on-disk contents; newer edits are retained rather than overwritten. Existing unsaved source-editor changes must be resolved first. Failed saves retain the working tree.

Drafts persist in VS Code workspace state against their source snapshot. Reopening restores them, reporting a conflict if the source changed. Closing a dirty view also opens an untitled Markdown recovery document. Saving clears the draft. Exports use Save As and target a separate file.

## Implementation and checks

The [Markdown adapter](../web/markdown.ts), [task model](../web/tree.ts), [annotation helpers](../web/toolAnnotation.ts), and [shared editor](../web/App.tsx) implement the format and interactions. The [document session](../web/Workspace.tsx) and [host controller](../extension/controller.ts) govern explicit saving and conflicts.

Run `npm test` and `npm run build:extension` for automated behavior, types, and both builds. The [VS Code integration test](../tests/vscode.integration.cjs) checks actual webview rendering, theme switching, annotated saves, recovery, undo, and external-edit conflicts; its launch command is in [development and testing](development.md). Automated checks do not cover native Fcitx5 or a manual visual inspection of every layout.

## Hierarchy visuals

Directory guides highlight the route from the visible root to the selected handle. Ancestor titles optionally use the cell-selection color; selected titles receive no additional highlight. Earlier siblings on the route darken only their vertical trunk, not their handles or horizontal connectors. Upper/lower stem overlays share the highlight; horizontal arms start beyond the trunk to avoid pale one-pixel gaps. Focused views start at the visible root.

Unchecked leaves use a 1.5 px plain ring or an asymmetric leaf outline with stalk and vein in 2 px strokes. Leaf drawings defaults on. The stalk meets the directory connector with a 3 px gap, within the same 18 px icon area as other handles. Checked leaves retain the filled circle/check mark. Expandable unchecked rings use 3 px strokes. View options change session state, not tasks; animation respects reduced motion.

## Selection and subtree clipboard

Navigation supports Ctrl/Cmd-click toggles and Shift-click inclusive visible ranges from a fixed anchor. Selection IDs and the anchor participate in outline history. The active row supplies the paste destination and keyboard navigation; selected rows share the selected-cell style and `aria-selected` state. The tree advertises multiple selection. Plain navigation/editing returns to a single selection.

Copy normalizes selected nodes to non-overlapping subtree roots in document order. Native clipboard events write version-1 tree JSON plus checklist Markdown. Paste inserts copies after the active task with fresh IDs and selects the inserted roots. Text controls retain native clipboard behavior.

Cut marks subtrees with dashed outlines without persisting or changing history. A matching paste moves the current sources with stable IDs as one history step. A session token identifies the cut where custom MIME data survives; plain-text-only browsers compare the exact pending Markdown snapshot. Self/descendant destinations are rejected, retaining pending state. Escape/Undo cancel before changing history; successful outline Copy, tree edits, imports, and completed paste clear pending state. Pending cuts are not restored by undo or persisted across reloads, and pasting in another host never removes the original sources.

The [selection helpers](../web/selection.ts) normalize roots and ranges; [clipboard operations](../web/clipboard.ts) validate payloads and copy/move groups. Both hosts use the same editor; extension saves remain explicit. Inside drag attachment inserts at child index zero. See [b2 implementation notes](b2_implementation.md) for validation.

## Deadline visualization

Optional `TaskNode.deadline` is a validated Gregorian `YYYY-MM-DD` date. Calendar-day arithmetic uses local year/month/day and UTC day ordinals, avoiding daylight-saving offsets. A 30-second clock refresh updates open panels after midnight. Unknown fields in a valid trailing Branchfold comment are retained in `metadata`; tools and deadline remain typed fields. A single merged comment is emitted on export. Invalid or ambiguous annotations remain literal content; a source-preserving deadline update rejects ambiguous comments.

`deadlines.ts` derives independent waves from the actual forest and visible row IDs. Each wave intersects its subtree with visible rows; ancestor deadlines survive subtree focus, while fully hidden descendant deadlines have no segments. All waves share a range from today to the furthest visible deadline, with overdue positions clamped to zero. Coincident waves receive small vertical offsets without changing their time position. Dense coincident deadlines can still require hover or keyboard focus to distinguish.

`DeadlinePanel.tsx` measures row centers with `ResizeObserver` and renders lightweight SVG flame segments in the same scrolling container. It observes visible rows after structural changes and window resizing. Muted ochre flame outlines, theme-specific fills, a subtle sage panel surface, and bordered date badges follow the editor’s visual language. The editor remains the only task-editing surface; the panel does not reorder or prioritize tasks. The shared UI supplies English/Chinese controls in both hosts.

`saveMarkdown` compares the source tree with the working tree excluding deadlines and runtime IDs. For deadline-only changes it patches annotation ranges in reverse order, retaining BOM, line endings, prose, and Markdown syntax outside the annotations. Existing tool and unknown metadata values survive. For structural/title/completion/tool changes it uses the established checklist export. The extension retains its version, disk-conflict, and undo protections. Website replacement imports use the same patching path for export while their source remains in session memory.
