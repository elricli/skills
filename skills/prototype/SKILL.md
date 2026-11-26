---
name: prototype
description: "Build UI wireframes and product prototypes as multiple page artboards on one navigable canvas. Use for /prototype, 原型图, 多页面原型, 画布原型, wireframes, screen flows, or comparing UI layouts before implementation."
disable-model-invocation: true
---

# Prototype

Deliver one canvas containing the product's different pages as separate artboards. The reviewer should see the page structure and flow together, then zoom into any page. Use this format for UI prototypes unless the user requests another format.

The artifact settles product and design questions. Keep its code disposable; carry approved decisions into the real implementation.

## Preserve the canvas UI

Use [the supplied canvas reference](references/canvas-reference.png) and the approved exceptions below as the visual specification outside the page interiors. Keep the title bar, project menu, Export and window controls, version selector, floating presentation/settings/zoom controls, canvas heading, artboard labels and actions, plain gray background, and bottom tool palette. Replace page content inside `.screen-inner`.

- `remove-ask-claude` removes the reference's Ask Claude button, popover, and handlers and recenters the tool palette.
- `compact-chrome` sets the title bar to 44 px, the floating Page and view controls to 34 px, and the bottom palette to 42 px with 32 px buttons and 16 px icons. Keep the template's compact spacing, colors, borders, and shadows. Use the title bar for the annotation save status and the project menu for annotation export.

Inspect the reference before changing the template. Do not substitute a dot grid, a permanent page-index row, another toolbar layout, or a restyled canvas. Those change the requested deliverable even when the pages themselves are correct.

## Shape the canvas

- Read the requested scope, references, earlier approvals, and the repo's design rules first. Infer a small page inventory from the task. Ask only about a product choice that materially changes the result and cannot be inferred.
- Give each page a stable ID, descriptive name, and viewport size. Include the pages needed to explain the requested flow. Separate important states such as empty results or a confirmation into labeled artboards when they need review.
- Arrange the main flow left to right, related states underneath, and alternative directions in labeled groups. Keep distinct pages visible together; a tab or variant switcher alone does not deliver the canvas.
- Draw recognizable page UI at the requested fidelity, with meaningful sample content and consistent navigation. Boxes labeled "list page" or "detail page" explain a sitemap, not the page design. A static screenshot collage loses the ability to inspect and revise the UI.
- Match the supplied reference's density, framing, and fidelity. When direction is open, derive it from the repo's design sources or explore a few relevant alternatives. Once direction is set, build it without another moodboard approval step.

## Build the artifact

Use an isolated scratch directory outside production source, following the project's convention or `<Project>-prototypes/<topic>/`. Keep the same directory, `index.html`, and preview tab for every round on that topic. Before starting a revision, check for `annotations.json` in that directory and read it when present. Use `pageId`, `artboardId`, and the relative coordinates to locate the reviewed version and artboard. For a file-only review, read the exported JSON or copied Markdown the user shares.

For an HTML deliverable, copy [assets/canvas.html](assets/canvas.html) to `index.html` in the scratch directory. It contains the reference canvas UI and editable example artboards. Replace the sample interiors with the requested product UI. Adjust artboard dimensions, names, and grouping to the requested pages while retaining the canvas controls and their styling. Retain the reference names and positions when verifying the canvas shell against the supplied screenshot.

The canvas needs:

- All in-scope page artboards mounted together in an overview, with enough space between them to distinguish each page.
- Panning, zoom controls, a fit-all action, and a readable view of an individual page. Scale the canvas without squeezing desktop pages into mobile layouts.
- A page index that focuses the corresponding artboard. Use labeled connectors when the flow is ambiguous.
- The interactions needed to evaluate the design. A main action can focus its destination artboard; forms and state changes can use local mock data. Make the main path understandable without a backend.

Group each version's `.artboard` elements in a direct child of `#world` with a stable `data-page-id` such as `v1` and a descriptive `data-page-label` such as `v1 · Initial`. Append the next version after the previous one in the same file and keep the earlier version available. The last group opens by default on refresh. The dropdown lists versions above the active version's artboard index. For a single round, keep the starter's `v1` group.

Give each artboard a `.page-label` with an `h2` and a `.screen` containing `.screen-inner`. Set `--frame-width` and `--frame-height`. Keep IDs unique across versions, including labels and form controls. Keep existing artboard IDs stable for saved feedback and point in-page `data-go` controls at artboard IDs within their own version. The canvas builds the index from those IDs and labels.

Keep the HTML self-contained and directly openable. For feedback the model can read from disk, optionally start the zero-dependency [preview server](scripts/serve.ts) with `bun <skill-dir>/scripts/serve.ts <prototype-dir> --port 0` and share its loopback URL. Keep the server running or reuse its port to keep the URL stable between rounds. The canvas saves annotations to `annotations.json` beside `index.html`. Direct file previews use browser storage and provide **复制标注（Markdown）** and **导出 annotations.json** in the project menu.

Read annotation coordinates in the unscaled canvas. Text, notes, and pen strokes use their starting point for artboard attribution. Frames, rectangles, and ellipses use their center. The relative coordinates are fractions of the artboard bounds. Marks on the blank canvas have null artboard and relative coordinates.

## Verify and hand off

Open the artifact with an available browser or rendering tool. Check the overview and inspect each page at a readable scale. Exercise panning, zoom, fit-all, page-index navigation, and the main user path. Check for clipped content, overlapping artboards, and canvas gestures swallowing normal page interactions. If browser verification is unavailable, report that limitation explicitly.

- With the server running, place text, a note, and each shape on an artboard. Check `annotations.json` for `pageId`, the artboard ID and label, and the entered text. Refresh, move a mark, delete one with the Select tool, and refresh again. Verify that text editing keeps Delete and Backspace inside the editor.
- Open `index.html` directly and confirm marks survive refresh in the same browser and that Markdown and JSON exports include the feedback. After adding a version, refresh that same page or server URL and verify the newest version opens. Switch back through the menu and confirm the earlier artboards and annotations remain available on their version.
- Capture the initial view at 1440×900 and check the title bar, corner controls, and centered palette for clipping, wrapping, or overlap.

For canvas UI changes, also capture the initial view as a PNG at the size and device scale in [references/canvas-baseline.json](references/canvas-baseline.json). Install the locked PNG dependency before the first comparison. Run these commands from this skill's directory.

```sh
bun install --cwd scripts --frozen-lockfile
bun scripts/compare_canvas.ts <actual.png> \
  --output <comparison-dir> --approved-change remove-ask-claude --approved-change compact-chrome
```

Keep the source image and original page exclusion rectangles fixed. Record further user-approved changes by name and scope before comparing. Inspect the difference image and per-region report. Report any residual outside the allowed areas as a failed pixel-exact check. Use the template's native controls for the comparison.

Deliver the editable artifact and its path, with an overview image and useful artboard closeups when the environment supports them. If you started the preview server, include its URL and the path to `annotations.json` for the next review round. Read that file before applying further changes. Name the artboards, describe which interactions are mocked, and identify open design decisions. Recommend a direction when alternatives were requested.

When the user approves implementation, stop extending the prototype. Carry the chosen pages, states, and interactions into the project's implementation workflow, preserving any decisions/features record it already uses.
