# UI

Documents about the web client specifically — how it is verified, and what it is verified against.
Architecture lives in [`../architecture/`](../architecture/README.md); phase evidence lives in
[`../reports/`](../reports/).

## How the UI is checked

Four gates, each answering something the others cannot:

| Gate | Question |
| --- | --- |
| `pnpm test` (jsdom) | Is the rendered markup labelled, landmarked and operable by keyboard? |
| `pnpm test:visual` (Chromium) | Does it meet contrast, and does it still look the same? |
| `pnpm verify:styles` | Did the design system's own classes reach the stylesheet at all? |
| `pnpm build` | Does it compile and route? |

The third exists because a stylesheet that is silently 64% too small is not a type error, a lint
error, a test failure or a build failure — see
[Phase 19](../reports/phase-19-shared-platform-compliance.md).
