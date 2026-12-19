"use strict"
const $ = (s, r = document) => r.querySelector(s)
const MAC = /Mac/.test(navigator.platform)
const clone = (v) => JSON.parse(JSON.stringify(v))
const el = (tag, props = {}, ...kids) => {
  const e = document.createElement(tag)
  for (const [k, v] of Object.entries(props)) {
    if (k.startsWith("on")) e.addEventListener(k.slice(2), v)
    else if (k in e && k !== "list") e[k] = v
    else e.setAttribute(k, v)
  }
  e.append(...kids.flat().filter((k) => k != null && k !== false))
  return e
}
const post = (url, body, signal) => fetch(url, { method: "POST", headers: { "X-Map-Studio": "1", "Content-Type": "application/json" }, body: JSON.stringify(body || {}), signal })
const api = async (url, body) => {
  const r = body === undefined ? await fetch(url) : await post(url, body)
  const d = await r.json()
  if (!r.ok) throw new Error(d.error || "Something went wrong")
  return d
}
const get = (path, o = cfg) => path.split(".").reduce((v, k) => v[k], o)
const put = (path, value, o = cfg) => { const ks = path.split("."); const last = ks.pop(); ks.reduce((v, k) => v[k], o)[last] = value }

// ── What the map is made of, in drawing order ──────────────────────────
const LAYERS = {
  hachures: ["Slope hachures", "line"], green_wash: ["Green tint", "wash"], parks: ["Parks", "fill"], lawns: ["Lawn grass", "fill"], lawn_trees: ["Trees on lawns", "fill"], woods: ["Woods", "fill"],
  cemeteries: ["Cemeteries", "fill"], pitches: ["Sports and play grounds", "fill"], green_edge: ["Edge of green areas", "line"], water_wash: ["Water tint", "wash"], water: ["Water", "fill"], bank: ["Bank", "line"], bank_inner: ["Second bank line", "line"],
  streets: ["Street outlines", "line"], lanes: ["Footpaths", "line"], rails: ["Railways", "line"], avenue_trees: ["Trees along avenues", "line"],
  district_lines: ["District boundary", "line"], block_wash: ["Building tint", "wash"], public_wash: ["Public building tint", "wash"], blocks_low: ["Low buildings", "fill"], blocks_mid: ["Ordinary buildings", "fill"], blocks_tall: ["Tall buildings", "fill"],
  public: ["Churches and public buildings", "fill"], great: ["Great buildings", "fill"], courtyards: ["Courtyards", "fill"], block_shadow: ["Building shadow", "solid"], block_inner: ["Second line inside", "line"], block_edge: ["Building outline", "line"],
  public_edge: ["Public building outline", "line"], church_cross: ["Church crosses", "solid"], grid: ["Reference grid", "line"],
}
const BASE = { green_wash: "base_green", block_wash: "base_buildings", water_wash: "base_water", streets: "base_streets" }
const NAMES = { street: "Streets", avenue: "Avenues and boulevards", quarter: "Quarters", park: "Parks", poi: "Landmarks", river: "Rivers" }
const TABS = [
  ["general", "General Settings"], ["title", "Title Block"], ["buildings", "Buildings", ["blocks_mid", "blocks_tall", "blocks_low", "great", "public", "courtyards", "block_edge", "block_inner", "block_shadow", "public_edge", "church_cross", "block_wash", "public_wash"]],
  ["streets", "Streets", ["streets", "lanes", "rails"]], ["names", "Names"],
  ["water", "Hydrography", ["water", "bank", "bank_inner", "water_wash"]], ["plants", "Canopy", ["parks", "woods", "lawn_trees", "lawns", "avenue_trees", "cemeteries", "pitches", "green_edge", "green_wash"]],
  ["more", "Relief & districts", ["hachures"]], ["ornaments", "Ornaments"],
]
const PATTERNS = {
  "Lines and dots": "hatch crosshatch triad lines serpentine dashes dots stipple concentric offsets spiral scribble hilbert truchet honeycomb scales sunburst isoline-blobs solid",
  Hydrography: "shore-lines waves scallops curls currents wave-net swells eddies ripples shallows marsh",
  Canopy: "doodle-trees isoline-stack canopy woodland forest conifers orchard vineyard garden grass meadow scrub fields sprouts leaves twigs growth",
  Built: "brick herringbone basket parquet setts flagstones tiles hexagons stairs grate chess cobbles terrazzo cemetery wood",
  "Ground and rock": "sand dunes soil gravel pebbles boulders scree cracked-earth dry-mud clay silt peat layered-soil chalky-soil sandstone siltstone shale limestone chalk conglomerate breccia coal granite basalt tuff gneiss schist salt marble",
}
// Google fonts: [name, has italic, has bold]
const FONTS = {
  "Engraved and antique": [["IM Fell English", 1, 0], ["IM Fell English SC", 0, 0], ["IM Fell DW Pica", 1, 0], ["IM Fell DW Pica SC", 0, 0], ["IM Fell Double Pica", 1, 0], ["IM Fell Great Primer SC", 0, 0], ["Cormorant Garamond", 1, 1], ["Cormorant SC", 0, 1], ["EB Garamond", 1, 1], ["Libre Caslon Text", 1, 0], ["Playfair Display", 1, 1], ["Playfair Display SC", 1, 1], ["Cinzel", 0, 1], ["Libre Baskerville", 1, 1]],
  "Script and hand": [["Pinyon Script", 0, 0], ["Tangerine", 0, 1], ["Petit Formal Script", 0, 0], ["Great Vibes", 0, 0], ["Caveat", 0, 1], ["Kalam", 0, 1], ["Architects Daughter", 0, 0]],
  Display: [["UnifrakturMaguntia", 0, 0], ["Rye", 0, 0], ["Poiret One", 0, 0], ["Limelight", 0, 0], ["Bebas Neue", 0, 0], ["Special Elite", 0, 0]],
  Modern: [["Josefin Sans", 1, 1], ["Work Sans", 1, 1], ["Barlow Condensed", 1, 1], ["Jost", 1, 1], ["Space Mono", 1, 1]],
  "For pen plotters": [["Single stroke", 0, 0]],
}
const FONTINFO = Object.fromEntries(Object.values(FONTS).flat().map(([n, i, b]) => [n, { italic: !!i, bold: !!b }]))
const SHEETS = { A4: [297, 210], A3: [420, 297], A2: [594, 420], A1: [841, 594], "600 × 470 mm": [600, 470], "500 × 700 mm": [500, 700], "18 × 24 in": [457, 610] }

let cfg, state, swatches
let tab = "general"
let open = new Set(["blocks_mid"])
let zoom = 1
let spot = { x: 0.593, y: 0.617 }
let lens = { open: false, zoom: 3 }
let undo = [], redo = [], last, baseline
let source = "style:0"
const art = {}

// ── Drawing ────────────────────────────────────────────────────────────
// Nothing is drawn until Draw is pressed. Three pictures make up the window: `base`, the plain map (seconds);
// `ornaments`, the title, rose, scale and border; `sheet`, the finished map.
const KINDS = ["base", "ornaments", "sheet"]
const drawn = {} // the settings each picture was drawn with
const busy = {} // and those it is being drawn with: { ctl, snap }
let look // the settings last sent to be drawn
let problem = {}
let held = false
const snapshot = () => clone(cfg)
/** The settings that differ between two sets, as paths. */
function diff(a, b, path = "", out = []) {
  if (a === b) return out
  if (!a || !b || typeof a !== "object" || typeof b !== "object" || Array.isArray(a) !== Array.isArray(b) || (Array.isArray(a) && a.length !== b.length)) out.push(path)
  else for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) diff(a[k], b[k], path ? `${path}.${k}` : k, out)
  return out
}
/** What a picture needs to match `now`: null for nothing, or { all, paints }. */
function todo(kind, now, was = busy[kind]?.snap || drawn[kind]) {
  if (!was) return { all: true }
  let all = false
  const paints = []
  for (const path of diff(was, now)) {
    const [a, b, c] = path.split(".")
    const l = a === "layers" && now.layers[b]
    const ground = (a === "place" && b !== "label") || a === "sheet"
    const style = a === "layers" || a === "names" || a === "districts" || ["nameClear", "heights", "tremble", "detail"].includes(a)
    if (kind === "sheet") all ||= ground || style || a === "paper" || (a === "border" && !["pattern", "spacing"].includes(b))
    else if (kind === "ornaments") all ||= ground || ["title", "rose", "scalebar", "border", "ink", "inkSoft", "paper", "ornamentFont", "ornamentItalic"].includes(a) || b === "parks"
    else if (kind === "base") {
      if (ground || (a === "border" && (b === "on" || b === "margin"))) all = true
      else if (l && BASE[b] && c === "on" && b !== "block_wash") all = true
      else if (l && BASE[b] && c === "color" && (l.on || b === "block_wash")) paints.push((svg) => paintGroup(svg, BASE[b], l.color))
    }
  }
  return all || paints.length ? { all, paints } : null
}
const stale = () => { const now = snapshot(); return KINDS.some((k) => todo(k, now)) }
/** Draw everything that no longer matches the settings: the quick pictures first, then the finished map. */
let run = 0
async function draw() {
  const me = ++run
  await halt()
  if (me !== run) return
  const snap = (look = snapshot())
  problem = {}
  recolour()
  const marks0 = marksFor(snap)
  await Promise.all(["base", "ornaments"].map((k) => render(k, snap)))
  if (me !== run || !todo("sheet", snap)) return
  // Outlines of public buildings usually arrive within seconds; do not draw the long one twice for them.
  busy.sheet = { ctl: new AbortController(), snap, since: Date.now() }
  say()
  const ready = await Promise.race([marks0, new Promise((r) => setTimeout(r, 20000))])
  if (me !== run) return
  await render("sheet", snap)
  if (ready || me !== run) return
  if ((await marks0) && me === run) await render("sheet", snap, true)
}
async function halt() {
  const on = KINDS.filter((k) => busy[k])
  for (const k of on) { busy[k].ctl.abort(); delete busy[k] }
  if (on.length) await post("/api/stop").catch(() => {})
}
// The true outlines of public buildings arrive from OpenStreetMap, once per area.
let marks = ""
/** Resolves to true when they are there, or false when another drawing began. */
async function marksFor(snap) {
  const me = run
  marks = ""
  while (me === run) {
    try { marks = (await api("/api/landmarks", { cfg: snap })).state } catch { marks = "failed" }
    say()
    if (marks === "ready") return true
    await new Promise((r) => setTimeout(r, marks === "loading" ? 1500 : 50000))
  }
  return false
}
async function render(kind, snap, again) {
  const need = again ? { all: true } : todo(kind, snap, drawn[kind] || null)
  if (!need) { if (busy[kind]?.snap === snap) delete busy[kind]; return say() }
  const job = (busy[kind] = { ctl: new AbortController(), snap, since: busy[kind]?.since || Date.now() })
  say()
  try {
    if (need.all) {
      const r = await post("/api/render", { cfg: snap, view: kind, only: null }, job.ctl.signal)
      if (r.status === 409) return
      if (!r.ok) throw new Error((await r.json()).error)
      if (kind === "sheet") {
        const url = URL.createObjectURL(await r.blob())
        const img = el("img", { className: "full", alt: "", draggable: false, src: url })
        await img.decode()
        if (busy[kind] !== job) return URL.revokeObjectURL(url)
        if (art.sheet) URL.revokeObjectURL(art.sheet.src)
        art.sheet = img
      } else {
        const text = await r.text()
        if (busy[kind] !== job) return
        const svg = document.importNode(new DOMParser().parseFromString(text, "image/svg+xml").documentElement, true)
        svg.removeAttribute("width"); svg.removeAttribute("height")
        svg.querySelector("style")?.remove()
        svg.classList.add(kind)
        svg.setAttribute("stroke-linecap", "round"); svg.setAttribute("stroke-linejoin", "round"); svg.setAttribute("fill", "none")
        art[kind] = svg
      }
    }
    if (!need.all) for (const f of need.paints) f(art[kind])
    drawn[kind] = snap
    if (kind === "base") under = undefined
    show()
  } catch (e) {
    if (e.name !== "AbortError" && busy[kind] === job) problem[kind] = e.message
  } finally {
    if (busy[kind] === job) { delete busy[kind]; say() }
  }
}
const group = (svg, id) => [...svg.children].find((g) => g.id === id)
/** Is this picture of the ground now under the paper? */
const here = (kind) => !!drawn[kind] && ["lat", "lng"].every((k) => drawn[kind].place[k] === cfg.place[k]) && ["width", "height", "scale"].every((k) => drawn[kind].sheet[k] === cfg.sheet[k])
/** The best picture of the ground there is. */
const ground = () => (here("sheet") ? "sheet" : here("base") ? "base" : null)
const sameSize = () => !!drawn.ornaments && ["width", "height"].every((k) => drawn.ornaments.sheet[k] === cfg.sheet[k])
function show() {
  $("#art").replaceChildren(...[ground(), sameSize() && "ornaments"].filter(Boolean).map((k) => art[k]).filter(Boolean))
  $("#sheet").style.background = (look || cfg).paper
  nudge()
  fresh()
  layout()
  handles()
  titleNow()
}
/** Title, rose and scale follow your hand before they are drawn again. */
function nudge() {
  if (!art.ornaments || !sameSize()) return
  for (const [prefix, k] of [["cart_", "title"], ["rose_", "rose"], ["scale_", "scalebar"]]) {
    const x = (cfg[k].x - drawn.ornaments[k].x) * cfg.sheet.width, y = (cfg[k].y - drawn.ornaments[k].y) * cfg.sheet.height
    for (const g of art.ornaments.children) if (g.id.startsWith(prefix)) x || y ? g.setAttribute("transform", `translate(${x} ${y})`) : g.removeAttribute("transform")
  }
}
let ticking
function say() {
  if (!cfg) return
  const s = $("#status"), b = $("#draw")
  const working = KINDS.some((k) => busy[k]), old = stale()
  const bad = KINDS.map((k) => problem[k]).filter(Boolean)[0]
  // Replacing the label while the button is pressed would lose the click in Safari's engine.
  const label = working && !old ? "Stop" : "Draw"
  if (b.textContent !== label) b.textContent = label
  b.disabled = !working && !old && !bad
  b.classList.toggle("main", old || !!bad)
  b.title = b.textContent === "Stop" ? "Stop drawing" : b.disabled ? "The drawing matches the settings" : `Draw the map with these settings (${MAC ? "⌘↩" : "Ctrl+Enter"})`
  s.className = bad ? "bad" : ""
  const since = busy.sheet && Math.round((Date.now() - busy.sheet.since) / 1000)
  s.textContent = bad ? `This could not be drawn.\n${bad}`
    : busy.base || busy.ornaments ? "Drawing…"
    : busy.sheet ? (marks === "loading" && since < 20 ? "Fetching the outlines of churches and public buildings…" : `Drawing the finished map… ${clock(since)}`)
    : marks === "failed" && here("sheet") && !old ? "OpenStreetMap did not send the public buildings, so circles stand in for them. Map Studio keeps trying." : ""
  clearTimeout(ticking)
  if (busy.sheet) ticking = setTimeout(say, 1000)
}
function layout() {
  if (framed()) return frame()
  const st = $("#stage")
  const { width: w, height: h } = cfg.sheet
  $("#sheet").style.left = $("#sheet").style.top = ""
  const px = Math.min((st.clientWidth - 34) / w, (st.clientHeight - 18) / h) * zoom
  $("#sheet").style.width = `${w * px}px`
  $("#sheet").style.height = `${h * px}px`
  lensLayout()
}
function setZoom(z, at) {
  if (framed()) return z === 1 ? fit() : ghost.easeTo({ zoom: ghost.getZoom() + Math.log2(z / zoom), duration: 250 })
  const st = $("#stage")
  const r = $("#sheet").getBoundingClientRect()
  const s = st.getBoundingClientRect()
  const p = at || [s.left + s.width / 2, s.top + s.height / 2]
  const f = [(p[0] - r.left) / r.width, (p[1] - r.top) / r.height]
  zoom = Math.min(14, Math.max(1, z))
  layout()
  const n = $("#sheet").getBoundingClientRect()
  st.scrollLeft += n.left + f[0] * n.width - p[0]
  st.scrollTop += n.top + f[1] * n.height - p[1]
}
/** Colour and thickness change on the drawing itself, at once. */
function paintGroup(svg, id, color, width) {
  const g = svg && group(svg, id)
  if (!g) return
  for (const n of [g, ...g.querySelectorAll("g,path")]) {
    const f = n.style.fill || n.getAttribute("fill")
    if (f && f !== "none") { if (n.style.fill) n.style.fill = color; else n.setAttribute("fill", color) }
    if (n.style.stroke && n.style.stroke !== "none") n.style.stroke = color
  }
  if (width && g.style.strokeWidth) g.style.strokeWidth = width
}

/** Title, rose, scale and border are set for a sheet 470 mm on its short side, and keep their proportion on any other (as in the template). */
const fitted = () => Math.min(2.5, Math.max(0.15, Math.min(cfg.sheet.width, cfg.sheet.height) / 470))
const mapMargin = () => (cfg.border.on ? 24 * fitted() : cfg.border.margin)
/** After the paper changes size, the title, rose and scale stay inside the border where they fit. */
function keepInside() {
  const O = fitted(), m = mapMargin() + 2 * O
  const { width: W, height: H } = cfg.sheet
  const T = cfg.title, r = 52 * cfg.rose.scale * O, k = cfg.scalebar.scale * O
  const hold = (v, half, all) => (half + m >= all / 2 ? 0.5 : Math.min(1 - (half + m) / all, Math.max((half + m) / all, v)))
  for (const [o, w, h] of [[T, (T.width * T.scale * O) / 2, (T.height * T.scale * O) / 2], [cfg.rose, r, r], [cfg.scalebar, 64 * k, 15 * k]]) { o.x = hold(o.x, w, W); o.y = hold(o.y, h, H) }
}

// ── Changing a setting ─────────────────────────────────────────────────
/** Set one or more settings; `final` ends the gesture and makes it one undo step. The drawing waits for Draw. */
function set(path, value, final = true) {
  for (const p of [].concat(path)) put(p, value)
  if (path === "sheet.width" || path === "sheet.height") samePlace()
  if (final) commit()
  else touched()
}
/** How much of the town is drawn; the template decides in the same way. */
const LEVELS = [["Every building", "every building, lane and courtyard"], ["No small buildings", "buildings without sheds, courtyard lines or service lanes"], ["Town blocks", "buildings joined into blocks, with the main streets outlined"], ["Main streets", "quarters between the main streets"]]
const levelNow = () => Number(cfg.detail) || (cfg.sheet.scale <= 10000 ? 1 : cfg.sheet.scale <= 16000 ? 2 : cfg.sheet.scale <= 28000 ? 3 : 4)
const levelNote = () => `${cfg.detail === "auto" ? `At 1:${Math.round(cfg.sheet.scale)} the map shows` : "The map shows"} ${LEVELS[levelNow() - 1][1]}.`
/** Other paper, same map: the scale changes so that the longer side still spans the same ground. */
function samePlace() {
  const was = JSON.parse(last).sheet, s = cfg.sheet
  s.scale = Math.round((Math.max(was.width, was.height) * was.scale) / Math.max(s.width, s.height))
  for (const i of document.querySelectorAll('[aria-label^="Scale 1 :"]')) i.value = s.scale
}
/** The window on the map follows the settings at once. */
function touched() {
  say()
  if (framed()) { frame(); fresh() }
  titleNow()
}
/** Lines that follow the location take its name, small enough to fit the frame. */
function nameCity() {
  const full = state.default.title.lines.find((l) => l.auto)?.size || 18
  for (const l of cfg.title.lines) if (l.auto) {
    l.text = cfg.place.label
    l.size = Math.min(full, Math.floor(((cfg.title.width - 16) / (0.72 * Math.max(1, l.text.length))) * 10) / 10)
  }
}
let sessionTimer
/** The app calls this before it quits. */
const saveNow = () => post("/api/session", { cfg, source, spot, lens, clean: last === baseline })
/** One undo step: the settings and the preset they came from. */
const step = () => ({ last, source, baseline })
function commit() {
  const was = JSON.parse(last).sheet
  if (was.width !== cfg.sheet.width || was.height !== cfg.sheet.height) keepInside()
  const now = JSON.stringify(cfg)
  if (now !== last) { undo.push(step()); if (undo.length > 100) undo.shift(); redo = []; last = now }
  show()
  after()
}
function after() {
  say()
  $("#undo").disabled = !undo.length
  $("#redo").disabled = !redo.length
  $("#edited").hidden = last === baseline
  $("#save").disabled = last === baseline && source.startsWith("mine:")
  $("#delete").hidden = !source.startsWith("mine:")
  clearTimeout(sessionTimer)
  sessionTimer = setTimeout(() => saveNow().catch(() => {}), 500)
}
function travel(from, to) {
  if (!from.length) return
  to.push(step())
  ;({ last, source, baseline } = from.pop())
  if (source.startsWith("mine:") && !state.presets.some((p) => `mine:${p.id}` === source)) { source = "style:0"; baseline = null }
  replaceCfg(JSON.parse(last))
  presetList()
  after()
}
function replaceCfg(next) {
  cfg = next
  panel(); show()
  if (framed() && !inSight()) fit()
}

// ── Controls ───────────────────────────────────────────────────────────
const row = (label, control) => el("label", { className: "row" }, el("span", {}, label), control)
const group2 = (label, control) => el("div", { className: "row" }, el("span", {}, label), control)
function num(label, path, min, max, step, unit = "") {
  const v = get(path)
  const range = el("input", { type: "range", min, max, step, value: v, "aria-label": `${label}, slider`, oninput: () => { box.value = +range.value; set(path, +range.value, false) }, onchange: commit })
  const box = el("input", { type: "number", min, step: "any", value: v, "aria-label": label, onchange: () => {
    const n = Math.max(min, Number(box.value))
    if (box.value === "" || !isFinite(n)) { box.value = get(path); return }
    box.value = range.value = n; range.value = n; set(path, n)
  } })
  return group2(label, el("div", { className: "num" }, range, el("span", { className: unit ? "u" : "u bare" }, box, el("i", {}, unit))))
}
function color(label, path) {
  const paths = [].concat(path)
  const a = el("input", { type: "color", value: get(paths[0]), "aria-label": label, oninput: () => { t.value = a.value; set(paths, a.value, false) }, onchange: () => { commit(); refreshMinis() } })
  const t = el("input", { type: "text", value: get(paths[0]), "aria-label": `${label}, code`, maxLength: 7, onchange: () => {
    const v = /^#?[0-9a-f]{6}$/i.test(t.value.trim()) ? `#${t.value.trim().replace("#", "").toLowerCase()}` : null
    if (!v) { t.value = a.value; return }
    a.value = t.value = v; set(paths, v); refreshMinis()
  } })
  return group2(label, el("div", { className: "color" }, a, t))
}
const check = (label, path, redraw = false) => el("label", {}, el("input", { type: "checkbox", checked: get(path), onchange: (e) => { set(path, e.target.checked); if (redraw) panel() } }), label)
const choose = (label, path, options, then) => row(label, el("select", { onchange: (e) => { set(path, e.target.value); then?.() } }, options.map(([v, n]) => el("option", { value: v, selected: v === get(path) }, n))))
const words = (label, path) => row(label, el("input", { type: "text", value: get(path), oninput: (e) => set(path, e.target.value, false), onchange: commit }))
const nice = (p) => (p === "none" ? "None" : (p[0].toUpperCase() + p.slice(1)).replace(/-/g, " "))

function swatch(p, ink = "#1d2a32") {
  const ns = "http://www.w3.org/2000/svg"
  const s = document.createElementNS(ns, "svg")
  s.setAttribute("viewBox", "0 0 24 13"); s.setAttribute("preserveAspectRatio", "xMidYMid slice"); s.setAttribute("aria-hidden", "true")
  s.style.color = ink; s.style.background = cfg.paper
  if (p !== "none" && swatches[p]) s.innerHTML = swatches[p].svg
  return s
}
function popover(anchor, ...kids) {
  const p = $("#pop")
  p.replaceChildren(...kids)
  p.showPopover()
  const a = anchor.getBoundingClientRect()
  p.style.left = `${Math.max(12, Math.min(a.left, innerWidth - p.offsetWidth - 12))}px`
  p.style.top = `${Math.max(12, Math.min(a.bottom + 6, innerHeight - p.offsetHeight - 12))}px`
  p.scrollTop = 0
  const on = $("[aria-pressed=true]", p)
  on?.scrollIntoView({ block: "center" }); on?.focus({ preventScroll: true })
}
function pattern(label, path, spacingPath, colorPath, then) {
  const b = el("button", { className: "pick", type: "button", onclick: () => popover(b,
    ...Object.entries({ "": "none", ...PATTERNS }).flatMap(([g, list]) => [g && el("h4", {}, g), el("div", { className: "swgrid" }, list.split(" ").map((p) => el("button", { type: "button", "aria-pressed": String(p === get(path)), onclick: () => {
      put(path, p)
      if (swatches[p]?.spacing) put(spacingPath, swatches[p].spacing)
      set(path, p); $("#pop").hidePopover(); then ? then() : panel()
    } }, swatch(p, get(colorPath)), nice(p))))].filter(Boolean))) })
  const mini = el("span", { className: "mini" }, swatch(get(path), get(colorPath)))
  b.append(mini, nice(get(path)))
  return group2(label, b)
}
const loaded = new Set(["Single stroke"])
function loadFont(name) {
  if (loaded.has(name)) return
  loaded.add(name)
  document.head.append(el("link", { rel: "stylesheet", href: `https://fonts.googleapis.com/css2?family=${encodeURIComponent(name)}${{ "11": ":ital,wght@0,400;0,700;1,400;1,700", "10": ":ital@0;1", "01": ":wght@400;700" }[`${+!!FONTINFO[name]?.italic}${+!!FONTINFO[name]?.bold}`] || ""}&display=swap` }))
}
function fontControl(label, path, { extra } = {}) {
  const f = get(path)
  loadFont(f.family)
  const info = FONTINFO[f.family] || { italic: true, bold: true }
  const pick = (family) => {
    const i = FONTINFO[family] || { italic: true, bold: true }
    set(path, { family, italic: !!f.italic && i.italic, weight: f.weight === 700 && i.bold ? 700 : 400 })
    $("#pop").hidePopover(); panel()
  }
  const b = el("button", { className: "pick", type: "button", onclick: () => {
    Object.values(FONTS).flat().forEach(([n]) => loadFont(n))
    const other = el("input", { type: "search", placeholder: "Any Google Fonts name", "aria-label": "Any Google Fonts name", style: "width:100%", onkeydown: (e) => { if (e.key === "Enter" && other.value.trim()) pick(other.value.trim()) } })
    popover(b, other, ...Object.entries(FONTS).flatMap(([g, l]) => [el("h4", {}, g), el("div", { className: "fonts" }, l.map(([n]) => el("button", { type: "button", "aria-pressed": String(n === f.family), style: `font-family:"${n}"`, onclick: () => pick(n) }, n)))]))
  } }, el("span", { className: "fontname", style: `font-family:"${f.family}";font-style:${f.italic ? "italic" : "normal"};font-weight:${f.weight || 400}` }, f.family))
  const style = el("div", { className: "inline" },
    el("label", {}, el("input", { type: "checkbox", checked: !!f.italic, disabled: !info.italic && !f.italic, onchange: (e) => { set(path, { ...get(path), italic: e.target.checked }); panel() } }), "Italic"),
    el("label", {}, el("input", { type: "checkbox", checked: f.weight === 700, disabled: !info.bold && f.weight !== 700, onchange: (e) => { set(path, { ...get(path), weight: e.target.checked ? 700 : 400 }); panel() } }), "Bold"), extra)
  return [group2(label, b), group2("", style)]
}

function card(id, name, body, { toggle, mini, said } = {}) {
  const on = toggle ? get(toggle) : true
  const c = el("div", { className: `card${open.has(id) ? " open" : ""}${on ? "" : " off"}` })
  c.dataset.card = id
  const b = el("div", { className: "body" })
  const fillBody = () => { if (!b.childElementCount) b.append(...body()) }
  c.append(el("div", { className: "head" },
    toggle && el("input", { type: "checkbox", checked: on, "aria-label": `Show ${name}`, onchange: (e) => { set(toggle, e.target.checked); c.classList.toggle("off", !e.target.checked) } }),
    el("button", { className: "name", type: "button", "aria-expanded": String(open.has(id)), onclick: (e) => {
      const o = c.classList.toggle("open"); e.currentTarget.setAttribute("aria-expanded", o); o ? open.add(id) : open.delete(id); fillBody()
    } }, name), said != null && el("span", { className: "said" }, said), mini && el("span", { className: "mini" }, mini())), b)
  if (open.has(id)) fillBody()
  return c
}
function lineSample(l) {
  const s = swatch("none")
  const d = l.line === "dotted" ? `0.01 ${Math.max(l.gap, 0.3)}` : l.line === "dash" ? `${l.gap * 2} ${l.gap}` : ""
  s.setAttribute("viewBox", "0 0 8 4.4")
  s.innerHTML = `<path d="M0 2.2H8" stroke-linecap="round" fill="none"/>`
  Object.assign(s.firstChild.style, { stroke: l.color, strokeWidth: Math.max(l.width, 0.08), strokeDasharray: d })
  return s
}
const flat = (c) => { const s = swatch("none"); s.style.background = c; return s }
function layerCard(id) {
  const [name, type] = LAYERS[id]
  const p = `layers.${id}`
  const l = () => cfg.layers[id]
  const mini = () => (type === "fill" ? swatch(l().pattern, l().color) : type === "line" ? lineSample(l()) : flat(l().color))
  return card(id, name, () => {
    if (type === "wash") return [color("Colour", `${p}.color`)]
    if (type === "solid") return [color("Colour", `${p}.color`), id === "block_shadow" ? num("Depth", `${p}.size`, 0.05, 1, 0.01, "mm") : num("Size", `${p}.size`, 0.4, 2.5, 0.05, "×")]
    const out = [color("Colour", `${p}.color`)]
    if (type === "line") {
      out.push(num("Thickness", `${p}.width`, 0.03, 1.2, 0.01, "mm"), choose("Style", `${p}.line`, [["solid", "Solid"], ["dotted", "Dotted"], ["dash", "Dashed"]], panel))
      if (l().line !== "solid") out.push(num("Spacing", `${p}.gap`, 0.2, 5, 0.05, "mm"))
    } else {
      out.unshift(pattern("Pattern", `${p}.pattern`, `${p}.spacing`, `${p}.color`))
      if (!["solid", "none"].includes(l().pattern)) {
        out.push(num("Thickness", `${p}.width`, 0.03, 0.6, 0.01, "mm"), num("Spacing", `${p}.spacing`, 0.25, 12, 0.05, "mm"), num("Angle", `${p}.angle`, -90, 90, 1, "°"))
        if (["doodle-trees", "isoline-stack"].includes(l().pattern)) out.push(num("Density", `${p}.density`, 0.05, 1, 0.05))
      }
    }
    return out
  }, { toggle: `${p}.on`, mini })
}
function refreshMinis() {
  for (const c of document.querySelectorAll("[data-card]")) {
    const l = cfg.layers[c.dataset.card]; const m = c.querySelector(".head .mini")
    if (!l || !m) continue
    const type = LAYERS[c.dataset.card][1]
    m.replaceChildren(type === "fill" ? swatch(l.pattern, l.color) : type === "line" ? lineSample(l) : flat(l.color))
  }
}
/** Every colour in use, with the settings that use it. */
function palette() {
  const found = new Map()
  const walk = (o, path) => { for (const [k, v] of Object.entries(o)) { const p = path ? `${path}.${k}` : k; if (v && typeof v === "object") walk(v, p); else if (typeof v === "string" && /^#[0-9a-f]{6}$/.test(v)) found.set(v, [...(found.get(v) || []), p]) } }
  walk(cfg, "")
  return [...found].sort((a, b) => b[1].length - a[1].length)
}
const usedBy = (paths) => {
  const n = [...new Set(paths.map((p) => { const [a, b, c] = p.split("."); return a === "layers" ? LAYERS[b][0] : a === "names" ? `${NAMES[b]} (names)` : a === "title" ? (b === "background" ? "Title background" : "Title text") : a === "districts" ? `District ${+c + 1}` : { paper: "Paper", ink: "Ornament ink", inkSoft: "Light ornament ink" }[a] || a }))]
  return n.length > 3 ? `${n.slice(0, 3).join(", ")} and ${n.length - 3} more` : n.join(", ")
}

const PANELS = {
  general: () => {
    const q = el("input", { type: "search", placeholder: "Town, street or landmark", "aria-label": "Find a place", style: "flex:1" })
    const res = el("div", { className: "stack" })
    const find = async () => {
      if (!q.value.trim()) return
      res.replaceChildren("Searching…")
      try {
        const list = await api(`/api/find?q=${encodeURIComponent(q.value.trim())}`)
        res.replaceChildren(...(list.length ? list.map((r) => el("button", { type: "button", style: "white-space:normal;text-align:left", onclick: () => {
          cfg.place = { label: r.label.split(",")[0], lat: r.lat, lng: r.lng }
          if (Math.hypot(r.lat - 48.857, r.lng - 2.343) > 0.15) cfg.districts.on = false
          spot = { x: 0.5, y: 0.5 }
          nameCity(); commit(); panel(); if (framed()) fit()
        } }, r.label)) : ["Nothing found. Try another spelling."]))
      } catch (e) { res.replaceChildren(`The search failed: ${e.message}`) }
    }
    const { width: w, height: h } = cfg.sheet
    const match = Object.entries(SHEETS).find(([, [a, b]]) => (a === w && b === h) || (a === h && b === w))?.[0] || "custom"
    return [
      el("h3", {}, "Location & size"),
      el("form", { style: "display:flex;gap:8px;margin-bottom:10px", onsubmit: (e) => { e.preventDefault(); find() } }, q, el("button", {}, "Find")), res,
      el("p", { className: "note", style: "margin-top:10px" }, `Location: ${cfg.place.label}. The search asks OpenStreetMap.`),
      num("Latitude", "place.lat", -80, 80, 0.0005), num("Longitude", "place.lng", -180, 180, 0.0005),
      num("Scale 1 :", "sheet.scale", 1000, 60000, 100),
      el("p", { className: "note" }, "The frame on the map chooses the area to show: pull its sides and corners. A larger scale number shows more ground."),
      choose("Detail", "detail", [["auto", "Follow the scale"], ...LEVELS.map(([n], i) => [String(i + 1), n])]),
      el("p", { className: "note", id: "level" }, levelNote()),
      el("h3", {}, "Paper"),
      row("Size", el("select", { onchange: (e) => { const s = SHEETS[e.target.value]; if (s) { cfg.sheet.width = s[0]; set("sheet.height", s[1]); panel() } } }, Object.keys(SHEETS).map((k) => el("option", { value: k, selected: k === match }, k)), el("option", { value: "custom", selected: match === "custom" }, "Custom"))),
      num("Width", "sheet.width", 100, 1200, 1, "mm"), num("Height", "sheet.height", 100, 1200, 1, "mm"),
      group2("", el("button", { type: "button", onclick: () => { cfg.sheet.width = h; set("sheet.height", w); panel() } }, "Turn the paper")),
      el("p", { className: "note" }, "The paper does not change the area shown. Larger paper gives finer streets and lettering, and takes longer to draw. The title and ornaments keep their proportion."),
      el("h3", {}, "Drawing"), color("Paper colour", "paper"), num("Hand tremble", "tremble", 0, 3, 0.1, "×"),
      el("h3", {}, "Colours"), el("p", { className: "note" }, "Every colour on the map. Changing one here changes it everywhere it is used."), ...palette().map(([c, paths]) => el("div", { style: "margin-bottom:14px" }, el("div", {}, usedBy(paths)), color("", paths))),
    ]
  },
  buildings: () => [el("h3", {}, "Building heights"), num("Low, below", "heights.low", 0, 30, 1, "m"), num("Tall, from", "heights.tall", 5, 100, 1, "m"), num("Great, from", "heights.great", 10, 200, 1, "m")],
  names: () => [num("Clear space", "nameClear", 0.05, 1.5, 0.05, "mm"), el("p", { className: "note" }, "A street is an avenue or boulevard when its name says so. All others (rue, place, quai, route…) follow Streets."), ...Object.entries(NAMES).map(([id, n]) => card(`name_${id}`, n, () => [
    ...fontControl("Font", `names.${id}.font`, { extra: check("Capitals", `names.${id}.upper`) }), num("Size", `names.${id}.size`, 0.8, 16, 0.1, "mm"), color("Colour", `names.${id}.color`)], { toggle: `names.${id}.on` }))],
  title: () => [
    el("div", { className: "inline" }, check("Show the title block", "title.on")), el("div", { id: "titlewarn", className: "warn" }),
    ...cfg.title.lines.map((l, i) => card(`line_${i}`, `Line ${i + 1}`, () => [
      row("Text", el("input", { type: "text", value: l.text, oninput: (e) => retitle(i, e.target.value), onchange: commit })),
      group2("", el("div", { className: "inline auto" }, el("label", {}, el("input", { type: "checkbox", checked: !!l.auto, onchange: (e) => { l.auto = e.target.checked; nameCity(); commit(); panel() } }), "Use the location name"))), ...fontControl("Font", `title.lines.${i}.font`), num("Size", `title.lines.${i}.size`, 1, 50, 0.1, "mm"), num("Space above", `title.lines.${i}.gap`, 0, 40, 0.5, "mm"), color("Colour", `title.lines.${i}.color`), i > 0 && num("Rule above", `title.lines.${i}.rule`, 0, 120, 1, "mm"),
      group2("", el("div", { className: "inline" },
        el("button", { type: "button", disabled: i === 0, onclick: () => { const L = cfg.title.lines; [L[i - 1], L[i]] = [L[i], L[i - 1]]; set("title.lines", L); panel() } }, "Move up"),
        el("button", { type: "button", onclick: () => { set("title.lines", cfg.title.lines.filter((_, k) => k !== i)); panel() } }, "Remove"))),
    ].filter(Boolean), { said: l.text })),
    el("p", { className: "inline" }, el("button", { type: "button", onclick: () => { const L = cfg.title.lines; open.add(`line_${L.length}`); set("title.lines", [...L, { ...clone(L[L.length - 1] || state.default.title.lines[0]), text: "New line", auto: false, gap: 5, rule: 0 }]); panel() } }, "Add a line"),
      el("button", { type: "button", title: "Road / Map / the city of / City name / based on OpenStreetMap / printed in 2026", onclick: () => {
        cfg.title.lines = state.default.title.lines.map((l, i) => { const o = cfg.title.lines[i]; return { ...clone(l), ...(o && { font: o.font, color: o.color }) } })
        nameCity(); commit(); panel()
      } }, "Use the default text")),
    el("p", { className: "note" }, "Sizes are for a 600 × 470 mm sheet. They grow and shrink with the paper."),
    el("h3", {}, "Frame"), el("div", { className: "inline" }, check("Frame", "title.frame"), check("Leaf sprays", "title.sprigs")),
    pattern("Band", "title.framePattern", "title.frameSpacing", "ink"), num("Band spacing", "title.frameSpacing", 0.25, 5, 0.05, "mm"),
    num("Width", "title.width", 30, 300, 1, "mm"), num("Height", "title.height", 20, 300, 1, "mm"), num("Overall size", "title.scale", 0.2, 2.5, 0.05, "×"), color("Background", "title.background"),
  ],
  ornaments: () => [
    card("rose", "Compass rose", () => [num("Size", "rose.scale", 0.2, 2.5, 0.05, "×"), choose("North", "rose.north", [["fleur", "Fleur-de-lis"], ["N", "Letter N"]]), words("East", "rose.east"), words("South", "rose.south"), words("West", "rose.west"), words("Motto", "rose.motto")], { toggle: "rose.on" }),
    card("scalebar", "Scale", () => [num("Size", "scalebar.scale", 0.2, 2.5, 0.05, "×"), words("Title", "scalebar.title"), choose("Upper bar", "scalebar.unit1", [["toises", "Toises"], ["feet", "Feet"], ["yards", "Yards"]], () => { const n = { toises: "Toises", feet: "Feet", yards: "Yards" }; set("scalebar.label1", n[cfg.scalebar.unit1]); panel() }), words("Upper label", "scalebar.label1"), words("Metres label", "scalebar.label2")], { toggle: "scalebar.on" }),
    card("border", "Border", () => [pattern("Band", "border.pattern", "border.spacing", "ink"), num("Band spacing", "border.spacing", 0.25, 5, 0.05, "mm"), num("Columns", "border.cols", 1, 25, 1), num("Rows", "border.rows", 1, 30, 1), num("Margin if off", "border.margin", 0, 60, 1, "mm")], { toggle: "border.on" }),
    layerCard("grid"),
    el("h3", {}, "Lettering and ink"), ...fontControl("Upright", "ornamentFont"), ...fontControl("Motto, units", "ornamentItalic"), color("Ink", "ink"), color("Light ink", "inkSoft"),
  ],
  more: () => [
    el("h3", {}, "Paris arrondissements"), el("p", { className: "note" }, "The district data covers Paris only."), el("div", { className: "inline" }, check("Show the districts", "districts.on")),
    num("Tint width", "districts.width", 0.5, 20, 0.5, "mm"), ...[0, 1, 2, 3].map((i) => color(`Tint ${i + 1}`, `districts.colors.${i}`)), layerCard("district_lines"),
  ],
}
function panel() {
  const p = $("#panel")
  const at = p.dataset.tab === tab ? p.scrollTop : 0
  const [, name, layers = []] = TABS.find((t) => t[0] === tab)
  p.dataset.tab = tab
  p.replaceChildren(el("h2", {}, name), ...layers.map(layerCard), ...(PANELS[tab]?.() || []))
  p.scrollTop = at
  $("#tabs").replaceChildren(...TABS.map(([id, n]) => el("button", { type: "button", "aria-current": String(id === tab), onclick: () => go(id) }, n)))
  if (tab === "title") warnTitle()
}
function go(id, focusCard) {
  tab = id
  if (focusCard) open.add(focusCard)
  panel()
  if (focusCard) { const c = $(`[data-card="${focusCard}"]`); c?.scrollIntoView({ block: "start" }); c?.querySelector(".name").focus({ preventScroll: true }) }
}
/** New words for a line, shown everywhere at once. */
function retitle(i, text) {
  const l = cfg.title.lines[i], c = $(`[data-card="line_${i}"]`)
  if (l.auto) l.auto = false
  l.text = text
  if (c) {
    $(".said", c).textContent = text
    const t = $("input[type=text]", c), a = $(".auto input", c)
    if (t && t !== document.activeElement) t.value = text
    if (a) a.checked = false
  }
  touched()
}
/** Where each line of the title stands on the paper, in mm, as the template places them. */
function titleSpots() {
  const T = cfg.title, K = T.scale * fitted()
  let y = T.y * cfg.sheet.height - (T.height * K) / 2
  return T.lines.map((l) => {
    const rule = y + l.gap * K * 0.4
    const mid = y + (l.gap + l.size / 2) * K
    y = mid + (l.size / 2) * K
    return { mid, rule, size: l.size * K }
  })
}
/** The map measures letters by their capitals and centres a line on the font's own ascent and descent. */
const ruler = document.createElement("canvas").getContext("2d")
function shape(f) {
  ruler.font = `${f.italic ? "italic " : ""}${f.weight || 400} 100px "${f.family}", serif`
  const m = ruler.measureText("H")
  return { em: 100 / (m.actualBoundingBoxAscent || 70), drop: (m.fontBoundingBoxAscent - m.fontBoundingBoxDescent) / 200 }
}
document.fonts.addEventListener("loadingdone", () => $("#plate").childElementCount && titleNow())
const titleLook = (c) => JSON.stringify([{ ...c.title, x: 0, y: 0 }, c.ink])
/** Until Draw, the title block is shown as it is now set, in place of the drawn one. */
function titleNow() {
  const box = $("#plate"), T = cfg.title
  const late = !drawn.ornaments || !sameSize() || titleLook(drawn.ornaments) !== titleLook(cfg)
  for (const g of art.ornaments?.children || []) if (g.id.startsWith("cart_")) g.style.display = late ? "none" : ""
  box.replaceChildren()
  if (late && T.on) {
    const { width: W, height: H } = cfg.sheet
    const O = fitted(), K = T.scale * O, cx = T.x * W, cy = T.y * H, w = T.width * K, h = T.height * K
    const make = (tag, at, text) => { const e = document.createElementNS("http://www.w3.org/2000/svg", tag); for (const [k, v] of Object.entries(at)) e.setAttribute(k, v); if (text != null) e.textContent = text; return e }
    const rect = (d, more) => make("rect", { x: cx - w / 2 - d, y: cy - h / 2 - d, width: Math.max(0, w + 2 * d), height: Math.max(0, h + 2 * d), fill: "none", ...more })
    const svg = make("svg", { viewBox: `0 0 ${W} ${H}`, preserveAspectRatio: "none" })
    svg.append(rect(1.5 * O, { fill: T.background }))
    if (T.frame) {
      if (T.framePattern !== "none") svg.append(rect(-1.5 * K, { stroke: cfg.ink, "stroke-width": 3 * K, "stroke-opacity": T.framePattern === "solid" ? 1 : 0.28 }))
      for (const d of [0, 1.2 * O, -3 * K, -3 * K - 1.2 * O]) svg.append(rect(d, { stroke: cfg.ink, "stroke-width": 0.18 * O }))
    }
    titleSpots().forEach((s, i) => {
      const l = T.lines[i]
      loadFont(l.font.family)
      if (l.rule && i) svg.append(make("rect", { x: cx - (l.rule * K) / 2, y: s.rule - 0.175 * O, width: l.rule * K, height: 0.35 * O, fill: cfg.ink }))
      const { em, drop } = shape(l.font), size = s.size * em
      const t = make("text", { id: `now_t${i + 1}`, x: cx, y: s.mid + drop * size, fill: l.color, "text-anchor": "middle", "font-size": size }, l.text)
      Object.assign(t.style, { fontFamily: `"${l.font.family}", serif`, fontStyle: l.font.italic ? "italic" : "normal", fontWeight: l.font.weight || 400 })
      svg.append(t)
    })
    box.append(svg)
  }
  placeEditor()
  lensShow()
  if (tab === "title") warnTitle()
}
/** Type straight onto the title block. Return or a click elsewhere keeps the words, Escape drops them, Tab goes to the next line. */
let editing = null
function editLine(i) {
  endEdit(true)
  const was = { text: cfg.title.lines[i].text, auto: cfg.title.lines[i].auto }
  const box = el("input", { id: "typing", type: "text", value: was.text, "aria-label": `Line ${i + 1} of the title`, oninput: () => retitle(i, box.value), onblur: () => endEdit(true), onkeydown: (e) => {
    e.stopPropagation()
    if (e.key === "Enter") endEdit(true)
    else if (e.key === "Escape") endEdit(false)
    else if (e.key === "Tab") { e.preventDefault(); const n = (i + (e.shiftKey ? -1 : 1) + cfg.title.lines.length) % cfg.title.lines.length; endEdit(true); editLine(n) }
  }, onpointerdown: (e) => e.stopPropagation() })
  editing = { i, box, was }
  $("#sheet").append(box)
  placeEditor()
  box.focus({ preventScroll: true }); box.select()
}
function endEdit(keep) {
  if (!editing) return
  const { i, box, was } = editing
  editing = null
  if (!keep) { retitle(i, was.text); cfg.title.lines[i].auto = was.auto; if (tab === "title") panel() }
  box.remove()
  commit()
}
function placeEditor() {
  if (!editing) return
  const s = titleSpots()[editing.i], l = cfg.title.lines[editing.i]
  if (!s) return endEdit(true)
  const k = $("#sheet").clientWidth / cfg.sheet.width
  const px = Math.max(15, s.size * k * shape(l.font).em)
  Object.assign(editing.box.style, { left: `${cfg.title.x * 100}%`, top: `${(s.mid / cfg.sheet.height) * 100}%`, fontSize: `${px}px`, fontFamily: `"${l.font.family}", serif`, fontStyle: l.font.italic ? "italic" : "normal", fontWeight: l.font.weight || 400, color: l.color, background: cfg.title.background, width: `${Math.max(150, Math.min(cfg.title.width * cfg.title.scale * fitted() * k - 10, 900), l.text.length * px * 0.62 + 20)}px` })
}
function warnTitle() {
  const w = $("#titlewarn")
  if (!w) return
  w.textContent = ""
  if (!cfg.title.on) return
  const text = (i) => $(`#now_t${i + 1}`) || ($("#plate").childElementCount ? null : art.ornaments?.isConnected && group(art.ornaments, `cart_t${i + 1}`))
  const K = cfg.title.scale * fitted()
  const half = (cfg.title.width / 2) * K - (cfg.title.frame ? 4.2 * K : 0)
  const cx = cfg.title.x * cfg.sheet.width
  const bottom = cfg.title.y * cfg.sheet.height + (cfg.title.height / 2) * K
  const bad = cfg.title.lines.filter((l, i) => { const g = text(i); if (!g) return false; const b = g.getBBox(); return b.x < cx - half || b.x + b.width > cx + half || b.y + b.height > bottom })
  w.textContent = bad.length ? `Runs past the frame: ${bad.map((l) => `“${l.text}”`).join(", ")}. Use a smaller size or a larger frame.` : ""
}

// ── The stage: pick, pan, drag ─────────────────────────────────────────
$("#stage").addEventListener("pointerdown", (e) => {
  if (e.button || e.target.closest(".handle") || !e.target.closest("#sheet")) return
  if (framed()) grab(e)
})
// ── The preview: a magnifying glass that slides over the paper ─────────
const GLASS = 250
function showLens(on) {
  lens.open = on
  $("#lens").hidden = !on
  $("#look").setAttribute("aria-pressed", String(on))
  // It opens in sight, even when the paper is partly off the screen.
  if (on) {
    const s = $("#sheet").getBoundingClientRect(), f = $("#field").getBoundingClientRect()
    const x = s.left + spot.x * s.width, y = s.top + spot.y * s.height
    if (s.width && (x < f.left || x > f.right || y < f.top || y > f.bottom)) lensTo((Math.max(s.left, f.left) + Math.min(s.right, f.right)) / 2, (Math.max(s.top, f.top) + Math.min(s.bottom, f.bottom)) / 2)
  }
  lensShow(); after()
}
/** The glass holds a larger copy of what the paper shows. */
let under
function lensShow() {
  if (!lens.open) return
  const k = ground()
  if (under !== (k && art[k])) { under = k && art[k]; $("#lens .ground").replaceChildren(...(k ? [under.cloneNode(true)] : [])) }
  $("#lens .top").replaceChildren(...[sameSize() && art.ornaments, $("#plate").firstChild].filter(Boolean).map((e) => e.cloneNode(true)))
  $("#lens .tip").textContent = k ? "" : "Press Draw"
  lensLayout()
}
function lensLayout() {
  if (!lens.open || !cfg) return
  const s = $("#sheet"), w = s.offsetWidth, h = s.offsetHeight, z = lens.zoom
  Object.assign($("#lens").style, { left: `${s.offsetLeft + spot.x * w - GLASS / 2}px`, top: `${s.offsetTop + spot.y * h - GLASS / 2}px` })
  Object.assign($("#lens .under").style, { width: `${w * z}px`, height: `${h * z}px`, left: `${GLASS / 2 - spot.x * w * z}px`, top: `${GLASS / 2 - spot.y * h * z}px`, background: (look || cfg).paper })
}
/** Put the middle of the glass at a point of the screen, on the paper. */
function lensTo(x, y) {
  const r = $("#sheet").getBoundingClientRect(), c = (v) => Math.min(1, Math.max(0, v))
  spot = { x: c((x - r.left) / r.width), y: c((y - r.top) / r.height) }
  lensLayout()
}
$("#lens").addEventListener("pointerdown", (e) => {
  if (e.button) return
  e.preventDefault()
  const g = $("#lens"), b = g.getBoundingClientRect()
  const dx = b.left + b.width / 2 - e.clientX, dy = b.top + b.height / 2 - e.clientY
  g.setPointerCapture(e.pointerId)
  const move = (p) => lensTo(p.clientX + dx, p.clientY + dy)
  const up = () => { g.removeEventListener("pointermove", move); g.removeEventListener("pointerup", up); g.removeEventListener("pointercancel", up); after() }
  g.addEventListener("pointermove", move); g.addEventListener("pointerup", up); g.addEventListener("pointercancel", up)
})
$("#lens").addEventListener("wheel", (e) => {
  e.preventDefault()
  lens.zoom = Math.min(12, Math.max(1.5, lens.zoom * Math.exp(-e.deltaY / 300)))
  lensLayout(); after()
}, { passive: false })
$("#lens").addEventListener("keydown", (e) => {
  const k = { ArrowLeft: [-12, 0], ArrowRight: [12, 0], ArrowUp: [0, -12], ArrowDown: [0, 12] }[e.key]
  if (!k) return
  e.preventDefault()
  const b = $("#lens").getBoundingClientRect()
  lensTo(b.left + b.width / 2 + k[0], b.top + b.height / 2 + k[1]); after()
})

$("#stage").addEventListener("wheel", (e) => { if (framed()) { e.preventDefault(); ghost.getCanvas().dispatchEvent(new WheelEvent("wheel", e)); return } if (!e.ctrlKey && !e.metaKey) return; e.preventDefault(); setZoom(zoom * Math.exp(-e.deltaY / 180), [e.clientX, e.clientY]) }, { passive: false })

// ── The ghost: a plain map of everywhere, with the sheet as a window on it ─
let ghost, ghostReady = false
const framed = () => ghostReady
const metresPerPixel = () => (40075016.686 * Math.cos((cfg.place.lat * Math.PI) / 180)) / (512 * 2 ** ghost.getZoom())
/** Screen pixels for one millimetre of the sheet. */
const pxPerMm = () => cfg.sheet.scale / 1000 / metresPerPixel()
function ghostPaint() {
  const c = look || cfg, L = c.layers
  return { land: ["background-color", c.paper], green: ["fill-color", L.green_wash.on ? L.green_wash.color : "#e6e6e6"], grass: ["fill-color", L.green_wash.on ? L.green_wash.color : "#e6e6e6"], water: ["fill-color", L.water_wash.on ? L.water_wash.color : "#d5e0e8"], houses: ["fill-color", L.block_wash.color], small: ["line-color", L.streets.color], main: ["line-color", L.streets.color], towns: ["text-color", c.ink] }
}
function recolour() {
  if (!ghostReady) return
  for (const [id, [prop, value]] of Object.entries(ghostPaint())) if (ghost.getPaintProperty(id, prop) !== value) ghost.setPaintProperty(id, prop, value)
  ghost.setPaintProperty("towns", "text-halo-color", (look || cfg).paper)
}
function startGhost() {
  if (!window.maplibregl) return
  $("#ghost").hidden = false
  const P = ghostPaint()
  const layer = (id, type, source, extra = {}) => ({ id, type, source: "osm", "source-layer": source, ...extra, paint: { [P[id][0]]: P[id][1], ...extra.paint } })
  const road = (list) => ["match", ["get", "class"], list, true, false]
  const width = (a, b, c) => ["interpolate", ["exponential", 1.5], ["zoom"], 6, a, 13, b, 17, c]
  try {
    ghost = new maplibregl.Map({
      container: "ghost", center: [cfg.place.lng, cfg.place.lat], zoom: 13, minZoom: 2, maxZoom: 17, dragRotate: false, pitchWithRotate: false, touchPitch: false, dragPan: { maxSpeed: 250, deceleration: 4000 },
      style: { version: 8, glyphs: "https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf", sources: { osm: { type: "vector", url: "https://tiles.openfreemap.org/planet" } }, layers: [
        { id: "land", type: "background", paint: { [P.land[0]]: P.land[1] } },
        layer("green", "fill", "landcover", { filter: ["match", ["get", "class"], ["wood", "grass"], true, false] }),
        layer("grass", "fill", "landuse", { filter: ["match", ["get", "class"], ["cemetery", "zoo"], true, false] }),
        layer("water", "fill", "water"),
        layer("houses", "fill", "building", { minzoom: 13 }),
        layer("small", "line", "transportation", { minzoom: 13, filter: road(["minor", "service"]), paint: { "line-width": width(0.1, 0.3, 1.6), "line-opacity": 0.45 } }),
        layer("main", "line", "transportation", { filter: road(["motorway", "trunk", "primary", "secondary", "tertiary"]), paint: { "line-width": width(0.4, 0.9, 3) } }),
        layer("towns", "symbol", "place", { filter: road(["city", "town", "village", "suburb"]), layout: { "text-field": ["get", "name"], "text-font": ["Noto Sans Regular"], "text-size": ["match", ["get", "class"], "city", 17, "town", 14, 12] }, paint: { "text-halo-color": cfg.paper, "text-halo-width": 1.6 } }),
      ] },
    })
  } catch { ghost = null; return } // no WebGL: the sheet is shown on its own
  ghost.touchZoomRotate.disableRotation()
  ghost.keyboard.disableRotation()
  ghost.on("move", () => framed() && frame())
  ghost.on("resize", () => framed() && frame())
  ghost.once("load", () => { ghostReady = true; $("#field").classList.add("framed"); recolour(); if (framed()) { fit(0); show() } })
}
/** Put the sheet where it lies on the ghost. */
function frame() {
  const s = $("#sheet")
  const k = pxPerMm()
  const c = ghost.project([cfg.place.lng, cfg.place.lat])
  const { width: w, height: h, scale } = cfg.sheet
  Object.assign(s.style, { width: `${w * k}px`, height: `${h * k}px`, left: `${c.x - (w * k) / 2}px`, top: `${c.y - (h * k) / 2}px` })
  const x = c.x - (w * k) / 2, y = c.y - (h * k) / 2, f = $("#field")
  lensLayout()
  $("#veil").style.clipPath = `path(evenodd, "M0 0H${f.clientWidth}V${f.clientHeight}H0ZM${x} ${y}H${x + w * k}V${y + h * k}H${x}Z")`
  const km = (mm) => ((mm * scale) / 1e6).toFixed(1)
  const out = $("#pullers output")
  const level = $("#level")
  if (level) level.textContent = levelNote()
  if (out) out.textContent = `${km(w)} × ${km(h)} km on ${Math.round(w)} × ${Math.round(h)} mm paper, 1:${Math.round(scale)}`
  return k
}
/** While the drawing behind the window is out of date, the live map shows through it. */
function fresh() {
  const s = $("#sheet")
  const live = framed() && (held || !ground())
  s.classList.toggle("live", live)
  s.classList.toggle("unsized", !sameSize())
  if (live) {
    const { width: w, height: h } = cfg.sheet
    const m = mapMargin()
    $("#margin").innerHTML = `<svg viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" aria-hidden="true"><path fill-rule="evenodd" d="M0 0H${w}V${h}H0ZM${m} ${m}V${h - m}H${w - m}V${m}Z"/></svg>`
    $("#margin path").style.fill = (look || cfg).paper
  }
}
function fit(duration = 400) {
  const f = $("#field")
  const k = Math.min((f.clientWidth * 0.74) / cfg.sheet.width, (f.clientHeight * 0.72) / cfg.sheet.height)
  const z = Math.log2((40075016.686 * Math.cos((cfg.place.lat * Math.PI) / 180) * k) / (512 * (cfg.sheet.scale / 1000)))
  ghost.easeTo({ center: [cfg.place.lng, cfg.place.lat], zoom: z, duration, offset: [0, 12] })
}
function inSight() {
  const r = $("#sheet").getBoundingClientRect(), f = $("#field").getBoundingClientRect()
  return r.left > f.left && r.right < f.right && r.top > f.top + 30 && r.bottom < f.bottom
}
/** Follow a drag; `move` gets the distance in pixels. Escape puts everything back. */
function follow(e, cls, move) {
  const s = $("#sheet")
  const from = { place: { ...cfg.place }, sheet: { ...cfg.sheet } }
  const k = pxPerMm()
  let moved = false
  const at = (p) => {
    const dx = p.clientX - e.clientX, dy = p.clientY - e.clientY
    if (!moved && Math.hypot(dx, dy) < 4) return
    if (!moved) { moved = held = true; s.classList.add(cls) }
    move(dx, dy, from, k)
    fresh(); frame()
  }
  const end = (keep) => {
    removeEventListener("pointermove", at); removeEventListener("pointerup", up); removeEventListener("pointercancel", drop); removeEventListener("keydown", esc)
    s.classList.remove(cls)
    held = false
    if (!moved) return
    if (!keep) Object.assign(cfg, from)
    else { commit() }
    if (tab === "general") panel()
    show()
    if (!inSight()) fit()
  }
  const up = () => end(true), drop = () => end(false), esc = (k) => k.key === "Escape" && end(false)
  addEventListener("pointermove", at); addEventListener("pointerup", up); addEventListener("pointercancel", drop); addEventListener("keydown", esc)
}
/** Put the sheet's middle `x`, `y` pixels from where it was. */
function shift(from, x, y) {
  const c = ghost.project([from.place.lng, from.place.lat])
  const g = ghost.unproject([c.x + x, c.y + y])
  cfg.place = { ...from.place, lat: +g.lat.toFixed(6), lng: +g.lng.toFixed(6) }
}
function grab(e) {
  e.preventDefault()
  follow(e, "moving", (dx, dy, from) => shift(from, dx, dy))
}
/** Sides and corners choose the ground to show. The paper keeps its longer side and takes the shape of the area. */
const MINSCALE = 1000, MAXSCALE = 60000
function pullers() {
  const box = $("#pullers")
  if (box.childElementCount) return
  const cursors = { "-1,-1": "nwse", "1,1": "nwse", "1,-1": "nesw", "-1,1": "nesw" }
  for (const sx of [-1, 0, 1]) for (const sy of [-1, 0, 1]) {
    if (!sx && !sy) continue
    const side = !sx || !sy
    const i = el("i", { className: side ? `side ${sx ? "ew" : "ns"}` : "corner", title: side ? "Pull to show more or less of the map on this side" : "Pull to show more or less of the map", onpointerdown: (e) => {
      if (e.button) return
      e.preventDefault(); e.stopPropagation()
      follow(e, "sizing", (dx, dy, from, k) => {
        const { width: w, height: h, scale } = from.sheet
        if (side) {
          // The new area in the old paper's mm, no longer than four times its width; then the paper takes its shape.
          const lo = Math.max(w, h) * 0.1
          const nw = sx ? Math.min(h * 4, Math.max(h / 4, lo, w + (sx * dx) / k)) : w, nh = sy ? Math.min(w * 4, Math.max(w / 4, lo, h + (sy * dy) / k)) : h
          const ns = Math.min(MAXSCALE, Math.max(MINSCALE, (scale * Math.max(nw, nh)) / Math.max(w, h)))
          const f = Math.max(w, h) / Math.max(nw, nh)
          Object.assign(cfg.sheet, { width: Math.round(nw * f), height: Math.round(nh * f), scale: Math.round(ns) })
          shift(from, (sx * (nw - w) * k) / 2, (sy * (nh - h) * k) / 2)
        } else {
          // How far the corner went along the sheet's diagonal.
          const d = (sx * dx * w + sy * dy * h) / ((w * w + h * h) * k)
          const ns = Math.round(Math.min(MAXSCALE, Math.max(MINSCALE, scale * (1 + d))))
          cfg.sheet.scale = ns
          const f = ns / scale - 1
          shift(from, (sx * f * w * k) / 2, (sy * f * h * k) / 2)
        }
      })
    } })
    Object.assign(i.style, { left: `${(sx + 1) * 50}%`, top: `${(sy + 1) * 50}%`, cursor: side ? (sx ? "ew-resize" : "ns-resize") : `${cursors[`${sx},${sy}`]}-resize` })
    box.append(i)
  }
  box.append(el("output"))
}
pullers()

/** A handle in your hand is never replaced: typing elsewhere is saved, or a drawing arrives, while you press it. */
let gripped = false
function handles() {
  if (gripped) return
  const h = $("#handles")
  h.replaceChildren()
  const { width: W, height: H } = cfg.sheet
  const O = fitted(), K = cfg.title.scale * O, RK = cfg.rose.scale * O, SK = cfg.scalebar.scale * O
  const add = (name, o, w, ht, onmove, onclick, ondrag = nudge) => {
    const b = el("div", { className: "handle", tabIndex: 0, role: "button", "aria-label": `${name}. Arrow keys move it, Return opens its settings.` }, el("b", {}, name))
    const put2 = () => { b.style.left = `${(o.x - w / 2 / W) * 100}%`; b.style.top = `${(o.y - ht / 2 / H) * 100}%` }
    b.style.width = `${(w / W) * 100}%`; b.style.height = `${(ht / H) * 100}%`
    put2()
    let d
    b.addEventListener("pointerdown", (e) => { if (e.button) return; gripped = true; b.setPointerCapture(e.pointerId); d = { x: e.clientX, y: e.clientY, ox: o.x, oy: o.y, moved: false }; b.classList.add("drag") })
    b.addEventListener("pointermove", (e) => {
      if (!d) return
      const r = $("#sheet").getBoundingClientRect()
      if (!d.moved && Math.hypot(e.clientX - d.x, e.clientY - d.y) < 4) return
      d.moved = true
      o.x = Math.min(1, Math.max(0, d.ox + (e.clientX - d.x) / r.width)); o.y = Math.min(1, Math.max(0, d.oy + (e.clientY - d.y) / r.height))
      put2()
      ondrag()
      if (o === cfg.title) titleNow()
    })
    b.addEventListener("pointerup", (e) => { if (!d) return; const was = d; d = null; gripped = false; b.classList.remove("drag"); if (was.moved) onmove(); else { handles(); onclick(e) } })
    b.addEventListener("pointercancel", () => { d = null; gripped = false; b.classList.remove("drag"); commit() })
    b.addEventListener("keydown", (e) => {
      const s = e.shiftKey ? 10 : 1
      const k = { ArrowLeft: [-s, 0], ArrowRight: [s, 0], ArrowUp: [0, -s], ArrowDown: [0, s] }[e.key]
      if (k) { e.preventDefault(); o.x += k[0] / W; o.y += k[1] / H; put2(); onmove() } else if (e.key === "Enter") onclick(e)
    })
    h.append(b)
    return b
  }
  if (cfg.scalebar.on) add("Scale", cfg.scalebar, 130 * SK, 32 * SK, commit, () => go("ornaments", "scalebar"))
  if (cfg.rose.on) add("Compass rose", cfg.rose, 104 * RK, 104 * RK, commit, () => go("ornaments", "rose"))
  if (cfg.title.on) add("Title Block", cfg.title, (cfg.title.width + 3) * K, (cfg.title.height + 3) * K, commit, (e) => {
    const r = $("#sheet").getBoundingClientRect()
    const y = e.clientY ? ((e.clientY - r.top) / r.height) * H : -1
    const spots = titleSpots()
    if (!spots.length) return go("title")
    // The line nearest the click, or the first from the keyboard.
    const i = y < 0 ? 0 : spots.reduce((best, s, n) => (Math.abs(s.mid - y) < Math.abs(spots[best].mid - y) ? n : best), 0)
    go("title", `line_${i}`)
    editLine(i)
  })
}

// ── Presets ────────────────────────────────────────────────────────────
function presetList() {
  const opt = (v, n) => el("option", { value: v, selected: v === source }, n)
  $("#preset").replaceChildren(
    ...(state.presets.length ? [el("optgroup", { label: "My presets" }, state.presets.map((p) => opt(`mine:${p.id}`, p.name)))] : []),
    el("optgroup", { label: "Starter styles" }, state.styles.map((s, i) => opt(`style:${i}`, s.name))))
}
/** Settings saved by an older version gain whatever is new. */
const complete = (c, d = state.default) => {
  if (Array.isArray(d) || typeof d !== "object" || d === null) return c === undefined ? clone(d) : c
  if (c?.family) return c // a font is one choice: never mix in the default's italic
  const out = { ...c }
  for (const k of Object.keys(d)) out[k] = complete(c?.[k], d[k])
  return out
}
/** A starter style changes the look and keeps your place, sheet and words. */
function styled(s) {
  let next = clone(state.default)
  const recolor = (o) => { for (const [k, v] of Object.entries(o)) { if (v && typeof v === "object") recolor(v); else if (typeof v === "string" && s.colors?.[v]) o[k] = s.colors[v] } }
  recolor(next)
  for (const [p, v] of Object.entries(s.set || {})) {
    const ks = p.split("*")
    if (ks.length === 1) put(p, clone(v), next)
    else { const parent = get(ks[0].slice(0, -1), next); for (const k of Object.keys(parent)) put(ks[0] + k + ks[1], clone(v), next) }
  }
  if (cfg) {
    next.place = clone(cfg.place); next.sheet = clone(cfg.sheet); next.districts.on = cfg.districts.on && next.districts.on
    const L = next.title.lines
    next.title.lines = cfg.title.lines.map((l, i) => ({ ...clone(L[Math.min(i, L.length - 1)]), text: l.text, size: l.size, gap: l.gap, rule: l.rule }))
    for (const k of ["title", "rose", "scalebar"]) for (const j of ["x", "y", "on", "scale"]) next[k][j] = cfg[k][j]
    for (const j of ["width", "height"]) next.title[j] = cfg.title[j]
    for (const j of ["east", "south", "west", "motto", "north"]) next.rose[j] = cfg.rose[j]
    for (const j of ["title", "unit1", "label1", "label2"]) next.scalebar[j] = cfg.scalebar[j]
  }
  return next
}
function load(v) {
  const [kind, id] = [v.slice(0, v.indexOf(":")), v.slice(v.indexOf(":") + 1)]
  const next = kind === "mine" ? complete(clone(state.presets.find((p) => p.id === id).cfg)) : styled(state.styles[+id])
  undo.push(step()); redo = []
  source = v
  last = baseline = JSON.stringify(next)
  replaceCfg(next); presetList(); after()
}
async function savePreset(name) {
  try {
    const r = await api("/api/preset/save", { name, cfg })
    state.presets = r.presets
    source = `mine:${r.id}`
    baseline = last
    presetList(); after()
    return true
  } catch (e) { tell("The preset was not saved", e.message); return false }
}
function dialog(...kids) { const d = $("#dlg"); d.replaceChildren(...kids); if (!d.open) d.showModal(); return d }
const closeDlg = () => $("#dlg").close()
const tell = (title, text) => dialog(el("h2", {}, title), el("p", {}, text), el("div", { className: "actions" }, el("button", { className: "main", onclick: closeDlg }, "OK")))
function saveAs() {
  const mine = state.presets.find((p) => `mine:${p.id}` === source)
  const n = el("input", { type: "text", value: mine ? `${mine.name} copy` : "", maxLength: 80, "aria-label": "Preset name", placeholder: "Preset name" })
  const note = el("p", { className: "warn" })
  let sure = ""
  dialog(el("h2", {}, "Save as a preset"), el("form", { onsubmit: async (e) => {
    e.preventDefault()
    const name = n.value.trim()
    if (!name) { note.textContent = "Give the preset a name."; return }
    if (state.presets.some((p) => p.name === name) && sure !== name) { sure = name; note.textContent = "That name is taken. Save again to replace it."; return }
    if (await savePreset(name)) closeDlg()
  } }, el("p", {}, "It keeps everything: style, location, paper and title."), n, note, el("div", { className: "actions" }, el("button", { type: "button", onclick: closeDlg }, "Cancel"), el("button", { className: "main" }, "Save preset"))))
  n.select()
}
$("#preset").onchange = (e) => {
  const v = e.target.value
  if (last !== baseline) {
    e.target.value = source
    const name = e.target.querySelector(`option[value="${v}"]`).textContent
    dialog(el("h2", {}, "Leave your unsaved changes?"), el("p", {}, `Switching to “${name}” replaces the current settings. Undo brings them back.`), el("div", { className: "actions" }, el("button", { onclick: closeDlg }, "Keep editing"), el("button", { className: "main", onclick: () => { closeDlg(); load(v) } }, "Switch")))
  } else load(v)
}
$("#save").onclick = () => { const m = state.presets.find((p) => `mine:${p.id}` === source); m ? savePreset(m.name) : saveAs() }
$("#saveas").onclick = saveAs
$("#delete").onclick = () => {
  const m = state.presets.find((p) => `mine:${p.id}` === source)
  if (!m) return
  dialog(el("h2", {}, `Delete “${m.name}”?`), el("p", {}, "The preset is removed for good. The map on screen stays."), el("div", { className: "actions" }, el("button", { onclick: closeDlg }, "Cancel"), el("button", { className: "main", onclick: async () => {
    try { state.presets = (await api("/api/preset/delete", { id: m.id })).presets; source = "style:0"; baseline = null; presetList(); after(); closeDlg() } catch (e) { tell("The preset was not deleted", e.message) }
  } }, "Delete preset")))
}
$("#undo").onclick = () => travel(undo, redo)
if (!MAC) { $("#undo").title = "Undo (Ctrl+Z)"; $("#redo").title = "Redo (Ctrl+Shift+Z)" }
$("#redo").onclick = () => travel(redo, undo)
addEventListener("keydown", (e) => {
  if (!(e.metaKey || e.ctrlKey) || $("#dlg").open) return
  const k = e.key.toLowerCase()
  if (k === "enter") { e.preventDefault(); if (!$("#draw").disabled) draw() }
  if (k === "s") { e.preventDefault(); $("#save").click() }
  if (k === "z" && !/^(text|search|number)$/.test(document.activeElement?.type || "")) { e.preventDefault(); e.shiftKey ? travel(redo, undo) : travel(undo, redo) }
})

// ── Export ─────────────────────────────────────────────────────────────
const clock = (s) => (s < 60 ? `${s} s` : `${Math.floor(s / 60)} min ${s % 60} s`)
let kind = "pdf"
async function exportDlg() {
  let j
  try { j = await api("/api/export") } catch (e) { return tell("Map Studio is not answering", "Start it again from its window, then reload this page.") }
  if (j.state === "running") return exportRun()
  const opt = (v, t, s, off) => el("label", { className: "opt" }, el("input", { type: "radio", name: "kind", value: v, checked: kind === v, disabled: !!off, onchange: () => (kind = v) }), el("span", {}, t, el("small", {}, s)))
  const tick = (p, t, s) => el("label", { className: "opt" }, el("input", { type: "checkbox", checked: get(p), onchange: (e) => set(p, e.target.checked) }), el("span", {}, t, el("small", {}, s)))
  dialog(el("h2", {}, "Export the full map"), stale() && el("p", {}, "The export uses the current settings, including changes you have not drawn yet."),
    opt("pdf", "PDF", "For printing, at the exact paper size"), opt("svg", "SVG", "For Illustrator, Inkscape or Affinity"), opt("plotter", "Plotter SVG", "Pen strokes only, joined and ordered"), opt("script", "Script", "The draw.land script with your settings"),
    el("h3", { style: "margin:14px 0 2px;font-size:14px" }, "Quality"), tick("output.exactPublic", "Exact public buildings", "True outlines from OpenStreetMap instead of estimated circles"), tick("output.handHatch", "Hand-drawn hatching", "A slight tremble in every hatch line"),
    el("div", { className: "actions" }, el("button", { onclick: closeDlg }, "Cancel"), el("button", { className: "main", onclick: async () => { try { await api("/api/export", { cfg, kind }); exportRun() } catch (e) { tell("The export did not start", e.message) } } }, "Export")))
}
let polling
function exportRun() {
  clearInterval(polling)
  const head = el("h2", {}, "Exporting…"), step = el("p", { className: "step" }), time = el("p", {}), acts = el("div", { className: "actions" })
  const d = dialog(head, time, step, acts)
  acts.append(el("button", { onclick: () => api("/api/export/cancel", {}) }, "Cancel export"), el("button", { className: "main", onclick: closeDlg }, "Keep working"))
  const tickOnce = async () => {
    let j
    try { j = await api("/api/export") } catch { return }
    $("#export").textContent = j.state === "running" ? `Exporting ${clock(j.seconds)}` : "Export…"
    const here = d.open && head.isConnected
    if (j.state === "running") { if (here) { time.textContent = clock(j.seconds); step.textContent = j.step } return }
    clearInterval(polling)
    if (d.open && !here) return
    if (j.state === "done") dialog(el("h2", {}, "Your map is ready"), el("p", {}, `${j.file}, ${(j.size / 1e6).toFixed(1)} MB, made in ${clock(j.seconds)}.`), j.note && el("p", {}, j.note), el("div", { className: "actions" }, el("button", { onclick: () => post("/api/reveal") }, "Show in Finder"), el("button", { className: "main", onclick: closeDlg }, "Done")))
    else if (j.state === "cancelled") { if (here) closeDlg() } else tell("The export failed", j.error)
  }
  tickOnce(); polling = setInterval(tickOnce, 1000)
}
$("#export").onclick = exportDlg

$("#draw").onclick = () => ($("#draw").textContent === "Stop" ? (run++, halt().then(say)) : draw())
$("#look").onclick = () => showLens(!lens.open)
$("#zin").onclick = () => setZoom(zoom * 1.5)
$("#zout").onclick = () => setZoom(zoom / 1.5)
$("#zfit").onclick = () => setZoom(1)
new ResizeObserver(() => cfg && layout()).observe($("#field"))

;(async () => {
  try {
    ;[state, swatches] = await Promise.all([api("/api/state"), api("/swatches.json")])
  } catch (e) { $("#status").textContent = `Map Studio could not start: ${e.message}`; return }
  const s = state.session
  cfg = s?.cfg ? complete(s.cfg) : clone(state.default)
  if (s?.spot) spot = s.spot
  if (s?.lens && !("d" in s.lens)) Object.assign(lens, s.lens)
  if (s?.source && (s.source.startsWith("style:") ? state.styles[+s.source.slice(6)] : state.presets.some((p) => `mine:${p.id}` === s.source))) source = s.source
  last = JSON.stringify(cfg)
  const mine = state.presets.find((p) => `mine:${p.id}` === source)
  baseline = !s?.cfg || s.clean ? last : mine ? JSON.stringify(complete(clone(mine.cfg))) : null
  look = clone(cfg)
  presetList(); panel(); startGhost(); showLens(lens.open); draw(); after()
  if ((await api("/api/export")).state === "running") { exportRun() }
})()
