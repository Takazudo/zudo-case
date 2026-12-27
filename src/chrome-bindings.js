import { circuitDocMdxExtras } from "@takazudo/zudo-circuit-doc/mdx-extras";
import { createPrintedChrome } from "./navigation/printed-chrome.js";
import { TwoWayTable, TwoWayFrameTable } from "./components/two-way-table.jsx";
import { defineChromeBindings } from "@takazudo/zudo-doc/chrome-bindings";
import { PreviewFrame, PreviewLink, PreviewSource } from "./components/preview-links.jsx";
import { sidebars } from "./sidebars.js";
import { CaseViewer } from "./components/case-viewer.jsx";

const baseBindings = defineChromeBindings({
  mdxExtras: { ...circuitDocMdxExtras, PreviewFrame, PreviewLink, PreviewSource, TwoWayTable, TwoWayFrameTable, CaseViewer },
  sidebarsConfig: sidebars,
});

export const chromeBindings = {
  ...baseBindings,
  routeBindings: (routeCtx) => defineChromeBindings(createPrintedChrome(routeCtx, baseBindings)),
};
