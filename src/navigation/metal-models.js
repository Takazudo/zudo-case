// Only this mapping knows the order of the embedded assemblies in each preview.
const metalModels = [
  { key: "10box-metal", slot: 0, registry: "project/metal-r03.json" },
  { key: "7u40" },
  { key: "3u60" },
  { key: "7u60", slot: 1, registry: "project/metal-r03.json" },
  { key: "3u84", slot: 2, registry: "project/metal-r03.json" },
  { key: "7u84", slot: 3, registry: "project/metal-r03.json" },
].map(({ key, slot, registry }) => ({
  key,
  slot,
  registry,
  label:
    key === "10box-metal"
      ? key
      : "zudo-block-metal-" + key.toUpperCase().replace("U", "U-") + "HP",
}));
export const models = metalModels.map((m) => ({
  ...m,
  owner: m.label.toLowerCase(),
}));
