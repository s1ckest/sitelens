# Third-party notices

SiteLens' own source code is MIT licensed (see `LICENSE`). It depends on the following open-source software, which is installed through npm and is **not** copied into this repository. Each package keeps its own license, found in `node_modules/<package>/LICENSE` after `npm install`.

## Runtime dependencies

| Package | License | Use |
| --- | --- | --- |
| [axe-core](https://github.com/dequelabs/axe-core) | MPL-2.0 | Accessibility rules engine. Rule titles, descriptions and help links shown in reports come from axe-core at runtime. |
| [@axe-core/playwright](https://github.com/dequelabs/axe-core-npm) | MPL-2.0 | Runs axe-core inside Playwright pages. |
| [Playwright](https://github.com/microsoft/playwright) | Apache-2.0 | Browser automation, performance measurement, PDF rendering. |
| [Express](https://github.com/expressjs/express) | MIT | HTTP server. |

SiteLens uses axe-core and @axe-core/playwright unmodified. MPL-2.0 is a file-level copyleft license: if you modify the files of those packages and distribute them, you must make your modified files available under MPL-2.0. Using them as dependencies, as SiteLens does, places no obligations on SiteLens' own code.

## Browser binary

`npm run setup:browser` downloads a Chromium build provided by the Playwright project. Chromium is distributed under the BSD-3-Clause license and includes third-party components under their own licenses; see the `LICENSE` files and `about:credits` of the downloaded build.

## Build and development dependencies

React and React DOM (MIT), Vite (MIT), @vitejs/plugin-react (MIT), TypeScript (Apache-2.0), Vitest (MIT) and the `@types/*` packages (MIT). React and React DOM are bundled into `dist/web` by `npm run build`, so a built copy you redistribute should include their MIT notices. Vite keeps the license comments of bundled packages.
