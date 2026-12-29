import { models } from "./navigation/metal-models.js";
import { printedSidebar } from "./navigation/printed-tree.js";

const section = () => ({ items: [], scopeRoot: "configured" });

export const sidebars = {
  overview: section(),
  ...Object.fromEntries(models.map(({owner}) => [owner, section()])),
  "metal-case": section(),
  "printed-5mm": printedSidebar,
  "tenbox-v2": section(),
  "two-way": section(),
  "acrylic-case": section(),
  "fdm-guard": section(),
  shared: section(),
  development: section(),
  archive: section(),
};
