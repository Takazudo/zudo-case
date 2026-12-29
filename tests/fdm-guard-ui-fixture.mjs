// Only imported by the verification server in --fixture mode. Nothing is written to public/.
import {
  models,
  selection,
  root,
} from "../public/previews/fdm-guard-01/contract.js";
import { createHash } from "node:crypto";

export const hashes = Object.entries(models).flatMap(([mat, ids]) =>
  ids.flatMap((id) => [30, 50].map((h) => "#" + [mat, id, h].join("_"))),
);
const vertices = [
  [-1, -1, -1],
  [1, -1, -1],
  [1, 1, -1],
  [-1, 1, -1],
  [-1, -1, 1],
  [1, -1, 1],
  [1, 1, 1],
  [-1, 1, 1],
];
const faces = [
  0, 2, 1, 0, 3, 2, 4, 5, 6, 4, 6, 7, 0, 1, 5, 0, 5, 4, 2, 3, 7, 2, 7, 6, 0, 4,
  7, 0, 7, 3, 1, 2, 6, 1, 6, 5,
];
const points = faces.map((i) => vertices[i]);
function glb() {
  const bin = Buffer.from(new Float32Array(points.flat()).buffer);
  const json = JSON.stringify({
    asset: { version: "2.0" },
    buffers: [{ byteLength: bin.length }],
    bufferViews: [{ buffer: 0, byteLength: bin.length }],
    accessors: [
      {
        bufferView: 0,
        componentType: 5126,
        count: 36,
        type: "VEC3",
        min: [-1, -1, -1],
        max: [1, 1, 1],
      },
    ],
    meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }],
    nodes: [{ mesh: 0 }],
    scenes: [{ nodes: [0] }],
    scene: 0,
  });
  const body = Buffer.from(json.padEnd(Math.ceil(json.length / 4) * 4));
  const words = (...values) => Buffer.from(new Uint32Array(values).buffer);
  return Buffer.concat([
    words(
      0x46546c67,
      2,
      28 + body.length + bin.length,
      body.length,
      0x4e4f534a,
    ),
    body,
    words(bin.length, 0x004e4942),
    bin,
  ]);
}
export function fixture() {
  const routes = {},
    mesh = glb(),
    stl = Buffer.alloc(84 + 12 * 50);
  stl.writeUInt32LE(12, 80);
  points.forEach((xyz, i) =>
    xyz.forEach((v, j) =>
      stl.writeFloatLE(
        (v + 1) * [30, 5, 3][j],
        96 + Math.floor(i / 3) * 50 + (i % 3) * 12 + j * 4,
      ),
    ),
  );
  for (const dir of ["metal", "acrylic", "reference"]) {
    const base = root + dir + "/";
    const cases = hashes
      .map(selection)
      .filter((s) => s.manifest === base + "manifest.json")
      .map(({ key, id, material, lidMm, reference }) => {
        const width = id.includes("84") ? 0.22 : 0.13;
        const piece = (role, x, y, z, w, h, d, explode) => ({
          role,
          glb: "piece.glb",
          explode,
          matrix: [w, 0, 0, 0, 0, h, 0, 0, 0, 0, d, 0, x, y, z, 1],
        });
        function view(thickness) {
          const scene = [
            piece("sheet", 0, 0, 0, width, 0.045, 0.08, [0, 0, 0]),
            piece(
              "lid",
              0,
              0.045 + lidMm / 2000,
              0,
              width,
              lidMm / 2000,
              0.08,
              [0, 1, 0],
            ),
          ];
          if (!reference)
            for (const sign of [-1, 1])
              scene.push(
                piece("guard", sign * width, 0, 0.08, thickness, 0.045, 0.006, [
                  sign,
                  0,
                  0,
                ]),
              );
          return { scene, upper: "upper.svg", lower: "lower.svg" };
        }
        const stats = (visiblePct) => ({
          panels: [
            {
              id: "前板",
              visiblePct,
              panelAreaMm2: 10000,
              coveredMm2: (100 - visiblePct) * 100,
            },
          ],
          guardCount: reference ? 0 : 2,
          holeCount: 4,
          screwCount: 4,
          changes: [],
        });
        return {
          key,
          lidMm,
          status: reference ? "reference" : "study",
          sourceRevision:
            material === "acrylic"
              ? "ACRYLIC-01"
              : reference || id === "10box-metal"
                ? "EXPOSED-RAIL-01"
                : "EXPOSED-RAIL-02",
          before: stats(reference ? 100 : 80),
          after: reference ? null : stats(90),
          views: { before: view(0.025), after: reference ? null : view(0.01) },
          parts: reference
            ? []
            : [
                {
                  id: "検査用ガード",
                  role: "guard",
                  qty: 2,
                  stl: "piece.stl",
                  sha256: createHash("sha256").update(stl).digest("hex"),
                  bboxMm: [60, 10, 6],
                  printTransform: [
                    1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1,
                  ],
                  splitReason: null,
                },
              ],
          checks: ["表示テスト"],
          limitations: ["合成データ"],
        };
      });
    routes[base + "manifest.json"] = {
      type: "application/json",
      body: JSON.stringify({
        revision: "FDM-GUARD-01",
        units: "mm",
        production_approved: false,
        physical_validation: false,
        slicer_validation: false,
        cases,
      }),
    };
    for (const name of ["upper", "lower"])
      routes[base + name + ".svg"] = {
        type: "image/svg+xml",
        body:
          '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 60"><path d="M10 10H80V50" stroke="black" fill="none"/><text x="10" y="40">' +
          name +
          "</text></svg>",
      };
    routes[base + "piece.glb"] = { type: "model/gltf-binary", body: mesh };
    routes[base + "piece.stl"] = {
      type: "application/octet-stream",
      body: stl,
    };
  }
  return routes;
}
