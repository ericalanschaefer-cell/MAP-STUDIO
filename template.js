// A styled city plan. Every choice is in CFG below; Map Studio writes it, and it can be edited by hand.
const CFG = {} /*CFG*/
// VIEW "full": the finished sheet. "map": a detail without ornaments. "base": the sheet's plain layout. "ornaments": title, rose, scale and border only.
const VIEW = "full" /*VIEW*/
const ONLY = null /*ONLY*/
// A GeoJSON file of churches and public buildings beside this script, when there is one.
const LANDMARKS = null /*LANDMARKS*/
// The streets lettered as avenues and boulevards, by name. Without the list, the busiest roads are.
const AVENUES = null /*AVENUES*/
title(CFG.name)
output({ lat: 0, lng: 0, width: "100mm", height: "100mm", scale: "1:9000" }) /*OUTPUT*/

const L = CFG.layers
const PAPER = CFG.paper
const INK = CFG.ink
const FULL = VIEW === "full"
const DETAIL = VIEW === "map"
const MAP = VIEW !== "ornaments"
const ORN = FULL || VIEW === "ornaments"
const PLOTTER = CFG.output.plotter
const pen = (width = 0.13) => ({ color: INK, width: Math.max(0.05, width * O) })
const soft = (width = 0.1) => ({ color: CFG.inkSoft, width: Math.max(0.04, width * O) })
/** @returns {any} */
const font = (f) => (f.family === "Single stroke" ? "ems-readability-italic" : { origin: "google", family: f.family, weight: f.weight || 400, italic: !!f.italic })
const ground = (m) => (m * 1000) / world.scale

// ── Level of detail ─────────────────────────────────────────────────────
// 1 every building · 2 no small buildings or service lanes · 3 town blocks · 4 main streets and quarters
const LEVEL = Number(CFG.detail) || (world.scale <= 10000 ? 1 : world.scale <= 16000 ? 2 : world.scale <= 28000 ? 3 : 4)
const FINE = [1, 0.85, 0.7, 0.6][LEVEL - 1]
const LEFT_OUT = [[], ["block_inner", "lanes"], ["block_inner", "lanes", "courtyards", "lawn_trees", "block_shadow"], ["block_inner", "lanes", "courtyards", "lawn_trees", "block_shadow", "avenue_trees", "church_cross", "pitches", "public", "public_wash", "public_edge"]][LEVEL - 1]
for (const id of LEFT_OUT) L[id].on = false
for (const id of ["streets", "rails", "block_edge", "public_edge", "bank", "green_edge"]) L[id].width *= FINE

// ── The plate ───────────────────────────────────────────────────────────
const W = page.width
const H = page.height
// Title, rose, scale and border are set for a sheet 470 mm on its short side, and keep their proportion on any other.
const O = Math.min(2.5, Math.max(0.15, Math.min(W, H) / 470))
const MARGIN = DETAIL ? 0 : CFG.border.on ? 24 * O : CFG.border.margin
const M = { x0: MARGIN, y0: MARGIN, x1: W - MARGIN, y1: H - MARGIN }
const MW = M.x1 - M.x0
const MH = M.y1 - M.y0
const CX = (M.x0 + M.x1) / 2
const CY = (M.y0 + M.y1) / 2
const around = (d) => areas.shape({ at: [CX, CY], rect: [MW + 2 * d, MH + 2 * d] })
const plate = around(0)
const K = CFG.title.scale * O
const C = { w: CFG.title.width * K, h: CFG.title.height * K }
const CC = [CFG.title.x * W, CFG.title.y * H]
const RK = CFG.rose.scale * O
const R = 36 * RK
const RC = [CFG.rose.x * W, CFG.rose.y * H]
const SK = CFG.scalebar.scale * O
const SC = [CFG.scalebar.x * W, CFG.scalebar.y * H]
const cart = areas.shape({ at: CC, rect: [C.w, C.h] })
const roseDisc = areas.shape({ at: RC, circle: R + 15 * RK })
const scaleBox = areas.shape({ at: SC, rect: [128 * SK, 30 * SK] })

const mapIds = []
/** Draw a map layer when it is wanted. @returns {string[]} */
const mapDraw = (id, from, stroke) => {
  if (ONLY && !ONLY.includes(id)) return []
  draw({ id, from: from(), stroke })
  mapIds.push(id)
  return [id]
}
/** A flat tint, left out for the plotter. */
const tint = (id, area, color) => (PLOTTER ? [] : mapDraw(id, () => fills.fill({ in: area(), pattern: "none", background: color }), undefined))
const wash = (id, area) => (L[id].on ? tint(id, area, L[id].color) : [])
const strokeOf = (l) => {
  const base = { color: l.color, width: l.width }
  if (l.line === "dotted") return { ...base, style: "dotted", cap: "round", mark: "0.01mm", gap: l.gap }
  if (l.line === "dash") return { ...base, style: "dash", dash: l.gap * 2, gap: l.gap }
  return base
}
/** A line layer, as its settings say. */
const line = (id, from) => (L[id].on ? mapDraw(id, from, strokeOf(L[id])) : [])
/** A patterned layer, as its settings say. */
const fill = (id, area, extra = {}) => {
  const l = L[id]
  if (!l.on || l.pattern === "none") return []
  const o = { in: area(), pattern: l.pattern, ...extra }
  if (l.pattern !== "solid") {
    o.spacing = l.spacing
    if (l.angle) o.angle = l.angle
    if (l.pattern === "hatch") Object.assign(o, { wobble: 0.06, vary: 0.15 })
    if (l.pattern === "doodle-trees") Object.assign(o, { coverage: l.density, shadow: 1 })
    if (l.pattern === "isoline-stack") o.coverage = l.density
  }
  return mapDraw(id, () => fills.fill(o), { color: l.color, width: l.width })
}
const mask = (from, ids) => {
  const there = ids.filter((id) => mapIds.includes(id))
  if (there.length) compose.mask({ from: from(), occludes: there })
}

if (MAP) {
  // ── Map data ──────────────────────────────────────────────────────────
  // Parts thinner than `d` mm go; what stays keeps its corners.
  const without = (a, d) => areas.intersect(a, areas.grow(areas.grow(a, -d / 2), d))
  const allWater = areas.intersect(areas.polygons(features.tiles("water")), plate)
  const water = LEVEL < 4 ? allWater : without(allWater, 0.4)
  const bldgF = features.tiles("buildings")
  const buildings = areas.intersect(areas.polygons(bldgF), plate)
  const MAIN = ["motorway", "trunk", "primary", "secondary", "tertiary"]
  const network = (cls) => modules.roads({ from: features.where(features.tiles("roads", "paths", "rail"), { class: [...cls, "rail", "transit"] }) })
  // `roads` are outlined; `gaps` is the ground kept clear between blocks, small streets included.
  const roads = LEVEL === 1 ? modules.roads({ from: features.tiles("roads", "paths", "rail") }) : network(LEVEL === 2 ? [...MAIN, "minor", "busway", "path", "pedestrian"] : MAIN)
  const gaps = LEVEL === 3 ? areas.union(roads.area,
    areas.buffer(lines.of(features.where(features.tiles("roads"), { class: ["minor", "busway"] })), ground(4)),
    areas.buffer(lines.of(features.where(features.tiles("paths"), { subclass: "pedestrian" })), ground(3))) : roads.area
  const land = (...t) => areas.difference(areas.intersect(areas.polygons(features.tiles(...t)), plate), water)
  const parks = land("landcover:park,recreation_ground,village_green", "landuse:zoo")
  const lawns = land("landcover:grass/grass,meadow,grassland,garden,flowerbed,allotments")
  const woods = land("forest", "landuse:forest", "landcover:grass/scrub")
  const cemeteries = areas.intersect(areas.polygons(features.tiles("landuse:cemetery")), plate)
  const pitches = areas.intersect(areas.polygons(features.tiles("landuse:pitch,playground,track")), plate)
  const green = areas.union(parks, lawns, woods, cemeteries)

  if (VIEW === "base") {
    // The sheet's layout, quickly: flat tones and the larger streets.
    const main = features.where(features.tiles("roads"), { class: ["motorway", "trunk", "primary", "secondary", "tertiary"] })
    tint("base_green", () => green, L.green_wash.on ? L.green_wash.color : "#e6e6e6")
    tint("base_buildings", () => buildings, L.block_wash.color)
    tint("base_water", () => water, L.water_wash.on ? L.water_wash.color : "#d5e0e8")
    mapDraw("base_streets", () => lines.clip(lines.of(main), plate), { color: L.streets.color, width: 0.35 })
  } else {
    const joined = (a, d) => areas.grow(areas.grow(a, d), -d)
    const ilots = LEVEL === 1 ? joined(buildings, 0.3)
      : LEVEL === 2 ? without(joined(buildings, 0.3), 0.5)
      : without(areas.difference(areas.fillHoles(joined(buildings, LEVEL === 3 ? 0.4 : 0.6)), gaps, water), LEVEL === 3 ? 0.6 : 0.8)
    const tall = (min, max) => areas.polygons(features.where(bldgF, { render_height: max === undefined ? { min } : { min, max } }))
    const monuments = areas.intersect(tall(CFG.heights.great), plate)

    const hachureIds = line("hachures", () => lines.terrain({
      in: areas.difference(plate, water), angle: 90,
      style: { space_light: 6, space_dark: 2.4, space_steep: 1, dash_light: 0, dash_dark: 1, dash_cutoff: 0.35, dash_cutoff_soft: 0.55, mod_jitter: 0.3, mod_flat: 1, sun_azimuth: 315, sun_altitude: 40 },
    }))

    // ── Nature ──
    const greenIds = [
      ...wash("green_wash", () => green),
      ...fill("parks", () => areas.difference(parks, lawns, woods, cemeteries), { seed: 7 }),
      ...fill("lawns", () => lawns),
      ...fill("lawn_trees", () => lawns, { seed: 9 }),
      ...fill("woods", () => woods, { seed: 11 }),
      ...fill("cemeteries", () => cemeteries),
      ...fill("pitches", () => pitches),
      ...line("green_edge", () => lines.rings(green)),
    ]

    // ── Water ──
    const waterIds = [
      ...wash("water_wash", () => water),
      ...fill("water", () => water),
      ...line("bank", () => lines.rings(water)),
      ...line("bank_inner", () => lines.rings(areas.grow(water, -0.45))),
    ]

    // ── Streets ──
    const roadIds = [
      ...line("streets", () => roads.outlines),
      ...line("lanes", () => roads.trails),
      ...line("rails", () => roads.rails),
    ]
    const avenueIds = line("avenue_trees", () => {
      const l = lines.of(features.where(features.tiles("roads"), { class: ["trunk", "primary", "secondary"] }))
      return lines.clip(lines.rings(areas.buffer(l, ground(13))), areas.union(roads.area, ilots, water, green), { invert: true })
    })

    // ── The arrondissements (Paris only) ──
    let districtWashIds = []
    let districtLineIds = []
    if (CFG.districts.on) {
      const D = features.geojson("https://opendata.paris.fr/api/explore/v2.1/catalog/datasets/arrondissements/exports/geojson")
      const groups = [[1, 5, 9, 11, 15], [2, 4, 6, 13, 16, 18, 20], [3, 7, 12, 14, 17, 19], [8, 10]]
      districtWashIds = groups.flatMap((nums, i) => {
        const shape = areas.polygons(features.where(D, { c_ar: nums }))
        return tint(`district_wash_${i}`, () => areas.intersect(areas.difference(shape, areas.grow(shape, -CFG.districts.width)), plate), CFG.districts.colors[i])
      })
      districtLineIds = line("district_lines", () => lines.dedupe(lines.rings(areas.intersect(areas.polygons(D), plate))))
    }

    // ── Buildings ──
    const PUBLIC_TAGS = {
      building: ["church", "cathedral", "chapel", "basilica", "public", "government", "civic", "palace", "museum", "hospital", "university", "townhall"],
      amenity: ["place_of_worship", "townhall", "hospital", "library", "university", "courthouse"],
      tourism: "museum",
      historic: ["palace", "castle"],
    }
    // Exact outlines come from OpenStreetMap's slow query service, on the finished sheet only.
    const exact = FULL && CFG.output.exactPublic
    const publicSites = LANDMARKS ? areas.polygons(features.geojson(LANDMARKS)) : exact
      ? areas.polygons(features.osm(PUBLIC_TAGS))
      : areas.around(features.tiles("poi:place_of_worship,museum,hospital,town_hall,library,college,university"), ground(18))
    const publicBuildings = LEVEL > 3 ? areas.difference(plate, plate) : areas.intersect(ilots, publicSites)
    const plainBlocks = areas.difference(ilots, monuments, publicBuildings)
    // Heights are told apart building by building, so not once they are merged into blocks.
    const none = areas.difference(plate, plate)
    const lowBlocks = LEVEL > 2 ? none : areas.intersect(tall(0, CFG.heights.low), plainBlocks)
    const tallBlocks = LEVEL > 2 ? none : areas.intersect(tall(CFG.heights.tall), plainBlocks)
    const worship = features.tiles("poi:place_of_worship")
    const XK = L.church_cross.size * (LEVEL > 2 ? 0.7 : 1)
    const places = () => (LANDMARKS ? features.where(features.geojson(LANDMARKS), { amenity: "place_of_worship" }) : features.osm({ amenity: "place_of_worship" }))
    const churchPts = LANDMARKS || exact
      ? areas.intersect(areas.around(worship, 3.2 * XK), areas.grow(areas.polygons(features.where(places(), { religion: "christian" })), 0.3))
      : areas.around(worship, 3.2 * XK)
    const lens = (r, a, across) => {
      const d = areas.intersect(areas.around(worship, r * XK), churchPts)
      const t = a * XK
      return areas.intersect(areas.move(d, across ? [0, t] : [t, 0]), areas.move(d, across ? [0, -t] : [-t, 0]))
    }
    const arms = areas.union(lens(3.0, 2.72, false), areas.move(lens(2.2, 1.95, true), [0, -0.45 * XK]))
    // Churches close together make one wide blot between them: anything broader than an arm goes.
    const crosses = areas.difference(arms, areas.grow(areas.grow(arms, -0.42 * XK), 0.5 * XK))
    const solidLayer = (id, area) => (L[id].on ? mapDraw(id, () => fills.fill({ in: area(), pattern: "solid" }), { color: L[id].color }) : [])
    const sh = L.block_shadow.size
    const bldgIds = [
      ...wash("block_wash", () => plainBlocks),
      ...wash("public_wash", () => publicBuildings),
      ...fill("blocks_low", () => lowBlocks),
      ...fill("blocks_mid", () => areas.difference(plainBlocks, lowBlocks, tallBlocks), { inset: 0.25 }),
      ...fill("blocks_tall", () => tallBlocks, { inset: 0.25 }),
      ...fill("public", () => publicBuildings, { inset: 0.2 }),
      ...fill("great", () => areas.difference(monuments, publicBuildings)),
      ...fill("courtyards", () => areas.difference(areas.fillHoles(ilots), ilots, green, water), { inset: 0.3 }),
      ...solidLayer("block_shadow", () => areas.difference(areas.move(ilots, [sh, sh]), ilots)),
      ...line("block_inner", () => lines.rings(areas.grow(ilots, -0.4))),
      ...line("block_edge", () => lines.rings(ilots)),
      ...line("public_edge", () => lines.rings(publicBuildings)),
      ...solidLayer("church_cross", () => crosses),
    ]

    // ── Reference grid ──
    if (!DETAIL) line("grid", () => {
      const g = []
      for (let i = 1; i < CFG.border.cols; i++) g.push(areas.shape({ at: [M.x0 + (MW * i) / CFG.border.cols, CY], rect: [0.12, MH] }))
      for (let j = 1; j < CFG.border.rows; j++) g.push(areas.shape({ at: [CX, M.y0 + (MH * j) / CFG.border.rows], rect: [MW, 0.12] }))
      return lines.rings(areas.union(...g))
    })

    // ── Names ──
    const N = CFG.names
    const field = areas.grow(plate, -2)
    const rule = (id, tags, min, more = {}) => ({ id, tags, font: font(N[id].font), size: N[id].size, minSize: N[id].size * min, upper: N[id].upper, ...more })
    const names = modules.labels({
      from: [
        // Further out, only the larger roads are named.
        LEVEL > 2 ? features.where(features.tiles("road_names"), { class: MAIN }) : features.tiles("road_names"),
        features.tiles("water_name:*"),
        features.tiles("landcover:park,recreation_ground,garden"),
        features.tiles("poi:attraction,museum,monument,castle,place_of_worship"),
        features.tiles("place:suburb,quarter,neighbourhood,island"),
      ],
      in: FULL && CFG.rose.on ? areas.difference(field, areas.grow(roseDisc, 1)) : field,
      font: font(N.street.font),
      size: N.street.size,
      minSize: N.street.size * 0.55,
      padding: "0.25mm",
      spacing: "90mm",
      rules: [
        // A stop or sight named after an avenue would repeat its name in small letters: set aside, never drawn.
        ...(AVENUES && AVENUES.length ? [rule("poi", { "tiles:layer": "poi", name: AVENUES }, 0.73, { id: "echo" })] : []),
        rule("river", { "tiles:layer": "water_name" }, 0.7, { spacing: "220mm" }),
        rule("quarter", { "tiles:layer": "place" }, 0.7),
        rule("avenue", AVENUES ? { "tiles:layer": "transportation_name", name: AVENUES.length ? AVENUES : ["-"] } : { class: ["motorway", "trunk", "primary", "secondary"] }, 0.7),
        rule("park", { "tiles:layer": ["park", "landcover"] }, 0.55),
        rule("poi", { "tiles:layer": "poi" }, 0.73),
        rule("street", { "tiles:layer": "transportation_name" }, 0.55),
      ],
    })
    const shown = ["street", "park", "poi", "avenue", "quarter", "river"].filter((id) => N[id].on && !(LEVEL > 3 && id === "poi"))
    for (const id of shown) {
      const stroked = N[id].font.family === "Single stroke"
      mapDraw(`name_${id}`, () => (stroked ? names[id].lines : fills.fill({ in: names[id].area, pattern: "solid" })), stroked ? { color: N[id].color, width: 0.13 } : { color: N[id].color })
    }

    // Growing engraved letters outright takes minutes; a buffer along their outlines, letters included, covers the same in seconds.
    const letters = shown.map((id) => names[id].area)
    const nameHalo = shown.length ? areas.union(...letters, areas.buffer(lines.join(...letters.map((a) => lines.rings(a))), CFG.nameClear)) : null
    // ── What clears what ──
    const under = [...hachureIds, ...greenIds, ...waterIds]
    const TREES = ["parks", "lawn_trees", "woods"]
    mask(() => water, [...greenIds, ...hachureIds, ...districtWashIds, ...avenueIds])
    mask(() => green, [...districtWashIds, ...hachureIds])
    mask(() => roads.area, [...under.filter((id) => !TREES.includes(id)), ...bldgIds.filter((id) => id !== "block_shadow")])
    mask(() => ilots, [...under, ...districtLineIds])
    if (shown.length) mask(() => nameHalo, [...under, ...roadIds, ...bldgIds, ...avenueIds, ...districtWashIds, ...districtLineIds, "grid"])
    if (L.church_cross.on) mask(() => areas.grow(crosses, 0.35), ["public", "great", "blocks_mid", "blocks_tall", "blocks_low", "block_inner"])

    // ── A faint tremble, as a plate cut by hand ──
    const t = CFG.tremble
    const hand = (ids, o) => { const there = ids.filter((id) => mapIds.includes(id)); if (there.length) compose.hand(there, o) }
    if (t > 0) {
      hand(["streets", "block_edge", "block_inner", "bank", "bank_inner"], { wobble: 0.12 * t, tremor: 0.02 * t, overshoot: 0.1 * t, close: 0.15 })
      if (FULL && CFG.output.handHatch) hand(["blocks_mid", "blocks_tall", "public"].filter((id) => L[id].pattern === "hatch"), { wobble: 0.05 * t, wavelength: "4mm", tremor: 0.015 * t, overshoot: 0.06 * t })
    }
  }
  if (FULL && CFG.title.on) mask(() => areas.grow(cart, 2.5 * O), mapIds)
  if (FULL && CFG.scalebar.on) mask(() => areas.grow(scaleBox, 2 * O), mapIds)
  if (FULL && CFG.rose.on) mask(() => roseDisc, mapIds)
  if (!DETAIL) mask(() => areas.difference(page.frame, plate), mapIds)
}

if (ORN) {
  const plateText = (id, spec, color = INK) => {
    if (!spec.text.trim()) return
    if (spec.font === "ems-readability-italic") draw({ id, from: lines.text(spec), stroke: { color, width: 0.2 } })
    else draw({ id, from: fills.fill({ in: areas.text({ ...spec, counters: "open" }), pattern: "solid" }), stroke: { color } })
  }
  const F = { roman: font(CFG.ornamentFont), italic: font(CFG.ornamentItalic) }

  // ── Title block ──
  if (CFG.title.on) {
    const T = CFG.title
    draw({ id: "cart_paper", from: fills.fill({ in: areas.grow(cart, 1.5 * O), pattern: "solid" }), stroke: { color: T.background } })
    if (T.frame) {
      const cartIn = areas.shape({ at: CC, rect: [C.w - 6 * K, C.h - 6 * K] })
      if (T.framePattern !== "none") draw({ id: "cart_band", from: fills.fill({ in: areas.difference(cart, cartIn), pattern: T.framePattern, ...(T.framePattern === "solid" ? {} : { spacing: T.frameSpacing * O }) }), stroke: pen(0.1) })
      draw({ id: "cart_rules", from: lines.join(lines.rings(cart), lines.rings(cartIn), lines.rings(areas.grow(cart, 1.2 * O)), lines.rings(areas.grow(cartIn, -1.2 * O))), stroke: pen(0.18) })
    }
    if (T.sprigs) {
      const at = (s) => areas.shape({ at: [CC[0] + s * (C.w / 2 - 16 * K), CC[1] + C.h / 2 - 16 * K], circle: 9 * K })
      draw({ id: "cart_sprigs", from: fills.fill({ in: areas.union(at(-1), at(1)), pattern: "leaves", spacing: 1.6 * O, seed: 5 }), stroke: { color: L.parks.color, width: 0.12 } })
    }
    // Each line stands `gap` below the one above.
    let y = CC[1] - C.h / 2
    const rules = []
    T.lines.forEach((l, i) => {
      if (l.rule && i) rules.push(areas.shape({ at: [CC[0], y + l.gap * K * 0.4], rect: [l.rule * K, 0.35 * O] }))
      y += (l.gap + l.size / 2) * K
      plateText(`cart_t${i + 1}`, { at: [CC[0], y], text: l.text, size: l.size * K, font: font(l.font) }, l.color)
      y += (l.size / 2) * K
    })
    if (rules.length) draw({ id: "cart_flourish", from: fills.fill({ in: areas.union(...rules), pattern: "solid" }), stroke: { color: INK } })
  }

  // ── Scale bars ──
  if (CFG.scalebar.on) {
    const B = CFG.scalebar
    const S = { x: SC[0] - 56 * SK, y: SC[1] + 2 * SK, h: 1.6 * SK }
    draw({ id: "scale_paper", from: fills.fill({ in: areas.grow(scaleBox, O), pattern: "solid" }), stroke: { color: PAPER } })
    draw({ id: "scale_box", from: lines.join(lines.rings(scaleBox), lines.rings(areas.grow(scaleBox, -1.2 * SK))), stroke: pen(0.13) })
    plateText("scale_title", { at: [S.x + 56 * SK, S.y - 11 * SK], text: B.title, size: 4 * SK, font: F.roman })
    const bar = (y, unitM, label, id) => {
      // The longest round length that fits the box.
      const room = 96 * SK
      const unit = (unitM * 1000) / world.scale
      const steps = [1, 2, 5].flatMap((n) => [1, 10, 100, 1000, 10000].map((k) => n * k)).sort((a, b) => a - b)
      const step = steps.filter((n) => n * 5 * unit <= room).pop() || 1
      const seg = step * unit
      const cells = Array.from({ length: 5 }, (_, i) => areas.shape({ at: [S.x + seg * (i + 0.5), y], rect: [seg, S.h] }))
      draw({ id: `scale_${id}_fill`, from: fills.fill({ in: areas.union(cells[0], cells[2], cells[4]), pattern: "solid" }), stroke: { color: INK } })
      draw({ id: `scale_${id}_box`, from: lines.rings(areas.union(...cells)), stroke: pen(0.1) })
      for (let i = 0; i <= 5; i++) plateText(`scale_${id}_n${i}`, { at: [S.x + seg * i, y - S.h / 2 - 1.6 * SK], text: String(step * i), size: 1.8 * SK, font: F.roman })
      plateText(`scale_${id}_unit`, { at: [S.x + seg * 5 + 9 * SK, y], text: label, size: 2.4 * SK, font: F.italic })
    }
    bar(S.y - 1 * SK, B.unit1 === "toises" ? 1.949 : B.unit1 === "feet" ? 0.3048 : B.unit1 === "yards" ? 0.9144 : 1, B.label1, "a")
    bar(S.y + 7 * SK, 1, B.label2, "b")
  }

  // ── Compass rose ──
  if (CFG.rose.on) {
    const polar = (deg, r) => [r * Math.sin((deg * Math.PI) / 180), -r * Math.cos((deg * Math.PI) / 180)]
    const rosePoly = (pts) => areas.shape({ at: RC, points: pts })
    const roseLine = (a, b) => lines.shape({ at: RC, points: [a, b], closed: false })
    const ROSE_TIERS = [
      { id: "major", dirs: [0, 90, 180, 270], len: R - 3 * RK, w: 4.4 * RK },
      { id: "minor", dirs: [45, 135, 225, 315], len: R * 0.7, w: 3.4 * RK },
      { id: "least", dirs: [22.5, 67.5, 112.5, 157.5, 202.5, 247.5, 292.5, 337.5], len: R * 0.47, w: 2.2 * RK },
    ]
    draw({ id: "rose_paper", from: fills.fill({ in: roseDisc, pattern: "none", background: PAPER }) })
    const rhumbs = Array.from({ length: 32 }, (_, i) => roseLine([0, 0], polar(i * 11.25, R - 3 * RK)))
    draw({ id: "rose_rhumbs", from: lines.join(...rhumbs), stroke: soft(0.07) })
    draw({ id: "rose_rings", from: lines.join(lines.shape({ at: RC, circle: R + 0.8 * RK }), lines.shape({ at: RC, circle: R }), lines.shape({ at: RC, circle: R - 2.6 * RK })), stroke: pen(0.14) })
    const ticks32 = Array.from({ length: 32 }, (_, i) => roseLine(polar(i * 11.25, R - (i % 8 === 0 ? 4.2 : 2.6) * RK), polar(i * 11.25, R)))
    draw({ id: "rose_ticks", from: lines.join(...ticks32), stroke: pen(0.14) })
    const roseIds = []
    const tierAreas = ROSE_TIERS.map((t) => {
      const dark = t.dirs.map((a) => rosePoly([[0, 0], polar(a, t.len), polar(a + 90, t.w)]))
      const light = t.dirs.map((a) => rosePoly([[0, 0], polar(a, t.len), polar(a - 90, t.w)]))
      return { id: t.id, dark: areas.union(...dark), all: areas.union(...dark, ...light) }
    })
    for (const t of [...tierAreas].reverse()) {
      roseIds.push(draw({ id: `rose_${t.id}_ink`, from: fills.fill({ in: t.dark, pattern: "solid" }), stroke: { color: INK } }))
      roseIds.push(draw({ id: `rose_${t.id}_edge`, from: lines.rings(t.all), stroke: pen(0.16) }))
    }
    compose.mask({ from: tierAreas[0].all, occludes: ["rose_rhumbs", "rose_minor_ink", "rose_minor_edge", "rose_least_ink", "rose_least_edge"] })
    compose.mask({ from: tierAreas[1].all, occludes: ["rose_rhumbs", "rose_least_ink", "rose_least_edge"] })
    compose.mask({ from: tierAreas[2].all, occludes: ["rose_rhumbs"] })
    draw({ id: "rose_hub", from: lines.join(lines.shape({ at: RC, circle: 1.6 * RK }), lines.shape({ at: RC, circle: 0.7 * RK })), stroke: pen(0.16) })
    compose.mask({ from: areas.shape({ at: RC, circle: 1.6 * RK }), occludes: roseIds })
    // North is a fleur-de-lis, as on French charts; the other winds in French: Est, Sud, Ouest.
    const [nx, ny] = polar(0, R + 7.2 * RK)
    plateText("rose_N", { at: [RC[0] + nx, RC[1] + ny], text: CFG.rose.north === "fleur" ? "⚜" : CFG.rose.north, size: (CFG.rose.north === "fleur" ? 8 : 6) * RK, font: CFG.rose.north === "fleur" ? { origin: "google", family: "Noto Sans Symbols", weight: 400 } : F.roman })
    for (const [a, letter] of [[90, CFG.rose.east], [180, CFG.rose.south], [270, CFG.rose.west]]) {
      const [dx, dy] = polar(a, R + 5.6 * RK)
      plateText(`rose_w${a}`, { at: [RC[0] + dx, RC[1] + dy], text: letter, size: 4.2 * RK, font: F.roman })
    }
    plateText("rose_motto", { at: [RC[0], RC[1] + R + 10.6 * RK], text: CFG.rose.motto, size: 2.6 * RK, font: F.italic })
  }

  // ── Border ──
  if (CFG.border.on) {
    const BAND = 8 * O
    const ROPE = { from: BAND + 2.6 * O, to: BAND + 7 * O }
    const { cols, rows } = CFG.border
    draw({ id: "border", from: lines.join(lines.rings(plate), lines.rings(around(BAND)), lines.rings(around(BAND + 1.4 * O))), stroke: pen(0.2) })
    draw({ id: "border_heavy", from: lines.rings(around(BAND + 0.7 * O)), stroke: pen(0.5) })
    if (CFG.border.pattern !== "none") {
      const ropeW = ROPE.to - ROPE.from
      const corners = areas.union(...[[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([sx, sy]) => areas.shape({ at: [CX + sx * (MW / 2 + ROPE.from + ropeW / 2), CY + sy * (MH / 2 + ROPE.from + ropeW / 2)], rect: [ropeW + 2 * O, ropeW + 2 * O] })))
      const P = CFG.border.pattern
      draw({ id: "border_rope", from: fills.fill({ in: areas.difference(around(ROPE.to), around(ROPE.from), corners), pattern: P, ...(P === "solid" ? {} : { spacing: CFG.border.spacing * O }), ...(P === "hatch" ? { angle: 60 } : {}) }), stroke: pen(0.14) })
      draw({ id: "border_rope_rules", from: lines.join(lines.rings(around(ROPE.from)), lines.rings(around(ROPE.to))), stroke: pen(0.2) })
      draw({ id: "border_corners", from: lines.join(lines.rings(corners), fills.fill({ in: areas.grow(corners, -0.8 * O), pattern: "sunburst", spacing: 0.45 * O })), stroke: pen(0.12) })
      compose.mask({ from: corners, occludes: ["border_rope_rules"] })
    }
    const LETTERS = "ABCDEFGHIKLMNOPQRSTUVWXYZ"
    const marks = []
    for (let i = 0; i < cols; i++) for (const y of [M.y0 - BAND / 2, M.y1 + BAND / 2]) marks.push(areas.text({ at: [M.x0 + (MW * (i + 0.5)) / cols, y], text: LETTERS[i], size: 3.6 * O, font: F.roman, counters: "open" }))
    for (let j = 0; j < rows; j++) for (const x of [M.x0 - BAND / 2, M.x1 + BAND / 2]) marks.push(areas.text({ at: [x, M.y0 + (MH * (j + 0.5)) / rows], text: String(j + 1), size: 3.6 * O, font: F.roman, counters: "open" }))
    for (let i = 1; i < cols; i++) for (const y of [M.y0 - BAND / 2, M.y1 + BAND / 2]) marks.push(areas.shape({ at: [M.x0 + (MW * i) / cols, y], rect: [0.2 * O, BAND] }))
    for (let j = 1; j < rows; j++) for (const x of [M.x0 - BAND / 2, M.x1 + BAND / 2]) marks.push(areas.shape({ at: [x, M.y0 + (MH * j) / rows], rect: [BAND, 0.2 * O] }))
    draw({ id: "border_marks", from: fills.fill({ in: areas.union(...marks), pattern: "solid" }), stroke: { color: INK } })
  }
}

if (FULL && PLOTTER) {
  compose.linemerge("0.1mm")
  compose.filter({ minLength: "0.2mm" })
  compose.simplify("0.03mm")
  compose.linesort()
}
