import { type Address, hexToBytes, keccak256 } from "viem";

/**
 * Every address gets its own cement floor tile (gạch bông).
 *
 * The same address always gives the same tile, so a person can recognise an
 * account, a saved name or a token contract without reading 42 characters.
 * Two addresses that share their first and last characters still get different
 * tiles, because the tile is drawn from a hash of the whole address.
 *
 * A tile helps recognition. It is not proof. There are about four million of
 * them, so somebody who tries for long enough finds an address with the same
 * tile. The app always compares the full address as well (see address.ts).
 */

export const TILE_UNITS = 120;

/** Cement pigments. Every palette keeps the same order of roles. */
type Palette = {
  light: string;
  dark: string;
  main: string;
  second: string;
  spark: string;
  /** Lime wash for the walls around this floor. Not used in the tile itself. */
  wall: string;
};

const PALETTES: readonly Palette[] = [
  { light: "#f3f0e6", dark: "#1d4a40", main: "#b8432f", second: "#7fa596", spark: "#e9ad2d", wall: "#cfe0d7" },
  { light: "#eef1ee", dark: "#1f3857", main: "#6d95ab", second: "#c4493a", spark: "#f0c14b", wall: "#cbdce5" },
  { light: "#f6ecd2", dark: "#35251f", main: "#d9982b", second: "#2f6a55", spark: "#c0412d", wall: "#f4d58a" },
  { light: "#f5ebe6", dark: "#5f1d2c", main: "#d98577", second: "#8b9a97", spark: "#f1c56a", wall: "#f0d0c7" },
  { light: "#edefec", dark: "#2a3236", main: "#97a5a4", second: "#d99a2b", spark: "#b53a2c", wall: "#d5dcdb" },
  { light: "#eef3ea", dark: "#0f3f4c", main: "#2f8d84", second: "#e0a458", spark: "#d2562c", wall: "#c3dfd9" },
  { light: "#f2eedb", dark: "#33402a", main: "#8a9150", second: "#c9643c", spark: "#edc65c", wall: "#dfe1b4" },
  { light: "#f0f3f4", dark: "#24507d", main: "#9ec7d0", second: "#e3b13a", spark: "#c94f3d", wall: "#cbe0ea" },
];

type Role = Exclude<keyof Palette, "wall">;

/** Roles that read clearly on top of each role, best first. */
const READS_ON: Record<Role, readonly [Role, Role, Role]> = {
  light: ["dark", "main", "spark"],
  dark: ["light", "spark", "main"],
  main: ["light", "dark", "dark"],
  second: ["light", "dark", "light"],
  spark: ["dark", "light", "dark"],
};

/** `turns` copies of the path are drawn, each rotated a quarter turn. */
type Shape = { d: string; role: Role; turns: 1 | 4 };

export type Tile = {
  ground: string;
  shapes: { d: string; fill: string; turns: 1 | 4 }[];
  /** Colours the rest of the screen takes from this floor. */
  ink: string;
  wall: string;
};

const MID = TILE_UNITS / 2;
const point = (x: number, y: number) => `${+x.toFixed(2)} ${+y.toFixed(2)}`;
const polar = (cx: number, cy: number, radius: number, degrees: number) => {
  const angle = ((degrees - 90) * Math.PI) / 180;
  return point(cx + radius * Math.cos(angle), cy + radius * Math.sin(angle));
};

const disc = (cx: number, cy: number, r: number) =>
  `M${point(cx - r, cy)}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0Z`;

const star = (cx: number, cy: number, points: number, outer: number, inner: number, turn = 0) => {
  const step = 180 / points;
  const corners = Array.from({ length: points * 2 }, (_, i) =>
    polar(cx, cy, i % 2 ? inner : outer, turn + i * step),
  );
  return `M${corners.join("L")}Z`;
};

/** A leaf from the centre outwards: two mirrored arcs that meet in a point. */
const petal = (cx: number, cy: number, from: number, to: number, width: number, turn: number) => {
  const half = (to - from) / 2;
  const radius = +((half * half + width * width) / (2 * width)).toFixed(2);
  const start = polar(cx, cy, from, turn);
  const end = polar(cx, cy, to, turn);
  return `M${start}A${radius} ${radius} 0 0 1 ${end}A${radius} ${radius} 0 0 1 ${start}Z`;
};

const petals = (cx: number, cy: number, count: number, from: number, to: number, width: number, turn = 0) =>
  Array.from({ length: count }, (_, i) => petal(cx, cy, from, to, width, turn + (360 / count) * i)).join("");

/** How the tile is divided before any ornament. Says what each ornament sits on. */
type Field = {
  shapes: (role: Role) => Shape[];
  corner: "ground" | "field";
  edge: "ground" | "field";
  centre: "ground" | "field";
};

const FIELDS: readonly Field[] = [
  { shapes: () => [], corner: "ground", edge: "ground", centre: "ground" },
  {
    shapes: (role) => [{ d: `M60 0L120 60L60 120L0 60Z`, role, turns: 1 }],
    corner: "ground",
    edge: "field",
    centre: "field",
  },
  { shapes: (role) => [{ d: disc(60, 60, 60), role, turns: 1 }], corner: "ground", edge: "field", centre: "field" },
  {
    shapes: (role) => [{ d: "M0 0H60A60 60 0 0 1 0 60Z", role, turns: 4 }],
    corner: "field",
    edge: "field",
    centre: "ground",
  },
  {
    shapes: (role) => [{ d: "M35 0H85L120 35V85L85 120H35L0 85V35Z", role, turns: 1 }],
    corner: "ground",
    edge: "field",
    centre: "field",
  },
  {
    shapes: (role) => [{ d: "M0 0A60 60 0 0 1 60 60A60 60 0 0 1 0 0Z", role, turns: 4 }],
    corner: "field",
    edge: "ground",
    centre: "field",
  },
  {
    shapes: (role) => [{ d: star(60, 60, 8, 60, 45.9), role, turns: 1 }],
    corner: "ground",
    edge: "field",
    centre: "field",
  },
  {
    shapes: (role) => [{ d: "M12 12H108V108H12Z", role, turns: 1 }],
    corner: "ground",
    edge: "ground",
    centre: "field",
  },
];

type Ornament = (role: Role, second: Role, size: number) => Shape[];

/** Drawn once at the top-left corner and turned. Four tiles complete the shape. */
const CORNERS: readonly Ornament[] = [
  (role, second, size) => [
    { d: `M0 0H${22 + size * 4}A${22 + size * 4} ${22 + size * 4} 0 0 1 0 ${22 + size * 4}Z`, role, turns: 4 },
    { d: `M0 0H${11 + size * 2}A${11 + size * 2} ${11 + size * 2} 0 0 1 0 ${11 + size * 2}Z`, role: second, turns: 4 },
  ],
  (role, second, size) => [
    { d: `M0 0H${26 + size * 4}L0 ${26 + size * 4}Z`, role, turns: 4 },
    { d: `M0 0H${12 + size * 2}L0 ${12 + size * 2}Z`, role: second, turns: 4 },
  ],
  (role, second, size) => [
    { d: petal(0, 0, 0, 38 + size * 4, 8 + size, 135), role, turns: 4 },
    { d: `M0 0H12A12 12 0 0 1 0 12Z`, role: second, turns: 4 },
  ],
  (role, second, size) => [
    { d: `M0 0H${30 + size * 3}Q14 14 0 ${30 + size * 3}Z`, role, turns: 4 },
    { d: disc(0, 0, 7 + size), role: second, turns: 4 },
  ],
  (role, second, size) => [
    { d: `M0 0H${18 + size * 2}V${18 + size * 2}H0Z`, role, turns: 4 },
    { d: `M0 0H${9 + size}V${9 + size}H0Z`, role: second, turns: 4 },
  ],
  (role, second, size) => [
    { d: petal(0, 0, 4, 34 + size * 3, 6 + size, 112) + petal(0, 0, 4, 34 + size * 3, 6 + size, 158), role, turns: 4 },
    { d: disc(0, 0, 9 + size), role: second, turns: 4 },
  ],
];

/** Drawn at the middle of the top side and turned. The next tile completes it. */
const EDGES: readonly Ornament[] = [
  () => [],
  (role, _second, size) => [{ d: disc(60, 0, 9 + size * 2), role, turns: 4 }],
  (role, _second, size) => [{ d: `M${48 - size * 2} 0H${72 + size * 2}L60 ${14 + size * 2}Z`, role, turns: 4 }],
  (role, second, size) => [
    { d: petal(60, 0, 0, 20 + size * 2, 5 + size, 180), role, turns: 4 },
    { d: disc(60, 0, 5), role: second, turns: 4 },
  ],
  (role, _second, size) => [
    { d: petal(60, 0, 0, 24 + size * 2, 5, 140) + petal(60, 0, 0, 24 + size * 2, 5, 220), role, turns: 4 },
  ],
];

const CENTRES: readonly Ornament[] = [
  (role, second, size) => [
    { d: petals(60, 60, 8, 7, 34 + size * 3, 6, 0), role, turns: 1 },
    { d: disc(60, 60, 8), role: second, turns: 1 },
  ],
  (role, second, size) => [
    { d: petals(60, 60, 4, 0, 38 + size * 2, 9 + size, 0), role, turns: 1 },
    { d: petals(60, 60, 4, 6, 30, 5, 45), role: second, turns: 1 },
  ],
  (role, second, size) => [
    { d: star(60, 60, 8, 34 + size * 3, 24 + size * 2, 22.5), role, turns: 1 },
    { d: star(60, 60, 8, 18 + size, 9, 0), role: second, turns: 1 },
  ],
  (role, second, size) => [
    { d: star(60, 60, 4, 40 + size * 2, 11, 0), role, turns: 1 },
    { d: star(60, 60, 4, 24 + size, 8, 45), role: second, turns: 1 },
  ],
  (role, second, size) => [
    { d: disc(60, 60, 30 + size * 3), role, turns: 1 },
    { d: petals(60, 60, 6, 3, 26 + size * 2, 6, 0), role: second, turns: 1 },
  ],
  (role, second, size) => {
    const r = 14 + size;
    return [
      { d: disc(60, 60 - r, r) + disc(60, 60 + r, r) + disc(60 - r, 60, r) + disc(60 + r, 60, r), role, turns: 1 },
      { d: `M60 48L72 60L60 72L48 60Z`, role: second, turns: 1 },
    ];
  },
  (role, second, size) => [
    { d: `M60 ${24 - size * 2}L${96 + size * 2} 60L60 ${96 + size * 2}L${24 - size * 2} 60Z`, role, turns: 1 },
    { d: `M60 42L78 60L60 78L42 60Z`, role: second, turns: 1 },
  ],
  (role, second, size) => [
    { d: `M60 60C40 44 ${43 - size} ${26 - size} ${51 - size} ${24 - size}Q58 ${24 - size} 60 34Q62 ${24 - size} ${69 + size} ${24 - size}C${77 + size} ${26 - size} 80 44 60 60Z`, role, turns: 4 },
    { d: disc(60, 60, 7 + size), role: second, turns: 1 },
  ],
];

/** A network's own coin has no contract and so no address. It gets one fixed tile. */
export const COIN_TILE: Tile = {
  ink: "#2a3236",
  wall: "#d5dcdb",
  ground: "#2a3236",
  shapes: [
    { d: "M60 6L114 60L60 114L6 60Z", fill: "#edefec", turns: 1 },
    { d: "M60 24L96 60L60 96L24 60Z", fill: "#97a5a4", turns: 1 },
    { d: "M60 42L78 60L60 78L42 60Z", fill: "#edefec", turns: 1 },
    { d: "M0 0H20L0 20Z", fill: "#97a5a4", turns: 4 },
  ],
};

/** Plain cement with a joint around it, for a place that has no address yet. */
export const BARE_TILE: Tile = {
  ink: "#2a3236",
  wall: "#e6eae8",
  ground: "#c3cbc8",
  shapes: [{ d: "M1.5 1.5H118.5V118.5H1.5Z", fill: "#d7dddb", turns: 1 }],
};

export function tileFor(address: Address): Tile {
  const bytes = hexToBytes(keccak256(address.toLowerCase() as Address));
  let next = 0;
  const pick = <T,>(options: readonly T[]) => options[bytes[next++] % options.length];

  const palette = pick(PALETTES);
  const ground = pick(["light", "dark", "main"] as const);
  const fieldRole = READS_ON[ground][pick([0, 1])];
  const field = pick(FIELDS);
  const roleAt = (place: "corner" | "edge" | "centre") => (field[place] === "field" ? fieldRole : ground);

  const ornament = (place: "corner" | "edge" | "centre", options: readonly Ornament[]) => {
    const [first, second, third] = READS_ON[roleAt(place)];
    const role = place === "centre" ? first : pick([0, 1]) ? second : first;
    const inner = READS_ON[role].find((candidate) => candidate !== roleAt(place)) ?? third;
    return pick(options)(role, inner, pick([0, 1, 2]));
  };

  const shapes = [
    ...field.shapes(fieldRole),
    ...ornament("corner", CORNERS),
    ...ornament("edge", EDGES),
    ...ornament("centre", CENTRES),
  ];
  return {
    ink: palette.dark,
    wall: palette.wall,
    ground: palette[ground],
    shapes: shapes.map(({ d, role, turns }) => ({ d, turns, fill: palette[role] })),
  };
}

/** The tile as SVG markup, without a size so CSS decides. */
export function tileSvg(tile: Tile): string {
  const paths = tile.shapes
    .flatMap(({ d, fill, turns }) =>
      Array.from({ length: turns }, (_, turn) =>
        turn ? `<path d="${d}" fill="${fill}" transform="rotate(${turn * 90} ${MID} ${MID})"/>` : `<path d="${d}" fill="${fill}"/>`,
      ),
    )
    .join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${TILE_UNITS} ${TILE_UNITS}"><path d="M0 0H120V120H0Z" fill="${tile.ground}"/>${paths}</svg>`;
}
