// Hand training, phone only (Dec 18). Board, hand tracking, voice pacing and recording all run on this phone.
// Nothing is sent to the iMac. At the end the phone hands over a bundle (hand points + steps, small) and the
// camera video through the share sheet. Scored in the cloud by sand-table/bakeoff (pipe.py twin of the pipeline).
import { FilesetResolver, HandLandmarker } from "./mp/vision_bundle.mjs";
const BASE = new URL(".", import.meta.url).href;
const $ = (id) => document.getElementById(id);
const W = 1920, H = 1080, SX = 192, SY = 118;           // TV space, board sheet offset (same as the stage drill)
const params = new URLSearchParams(location.search);
const SPEED = Number(params.get("speed") || 1);          // rig only
const REACH = Number(params.get("reach") || localStorage.getItem("stage.reach") || 55);

// ---------------------------------------------------------------- board (same layout as boards.drill_board)
const ITEMS = [];
for (let r = 0; r < 3; r++) for (let c = 0; c < 4; c++) {
  const label = "ABC"[r] + (c + 1);
  ITEMS.push({ id: "d" + label.toLowerCase(), label, x: 360 + c * 124, y: 230 + r * 128, hit: [-58, -42, 116, 114], unit: true });
}
for (let i = 0; i < 8; i++) ITEMS.push({ id: "p" + (i + 1), x: 1080 + (i % 4) * 46, y: 260 + Math.floor(i / 4) * 46, hit: [-23, -23, 46, 46] });   // nearest pin wins
const ROUTE = [[150, 740], [330, 690], [470, 760], [640, 700], [800, 770], [980, 690], [1150, 760], [1380, 700]];
const item = (id) => ITEMS.find((i) => i.id === id);

const STEPS_FULL = (() => {
  const s = [["intro", null, "Hand training. Say done to start", 0, null],
    ["away", null, "Hands out of view", 3, null], ["rest", null, "Hands in view, relaxed", 5, null]];
  for (const u of ["da1", "dc3", "db2", "da4"]) s.push(["aim", u, "Point at the ring. Hold still", 0, null]);
  for (const u of ["db1", "da3", "dc2", "db4", "dc1"]) s.push(["tap", u, "Pinch tap the ring", 0, null]);
  for (const p of ["p1", "p6", "p3"]) s.push(["pin", p, "Pinch tap the small pin", 0, null]);
  for (const u of ["da2", "db3"]) s.push(["double", u, "Double tap the ring", 0, null]);
  for (const [u, d] of [["db2", [900, 560]], ["da1", [250, 150]], ["dc4", [1000, 420]]]) s.push(["drag", u, "Pinch and drag it to the X", 0, d]);
  for (const [u, d] of [["db3", [930, 600]], ["dc2", [1300, 420]]]) s.push(["fist", u, "Fist, move it to the X, open", 0, d]);
  s.push(["routept", null, "Tap each route dot, left to right", 0, null], ["trace", null, "Pinch and trace the route", 0, null],
    ["slowtrace", null, "Trace it again, slowly", 0, null]);
  for (const b of [["da1", "da2", "db1", "db2"], ["p1", "p2", "p5", "p6"]]) s.push(["box1", null, "One hand: pinch drag a box", 0, { box: b }]);
  for (const b of [["db3", "db4", "dc3", "dc4"], ["p3", "p4", "p7", "p8"]]) s.push(["box2", null, "Two hands: pinch the corners", 0, { box: b }]);
  s.push(["circle", "db2", "Pinch and circle the ring", 0, null]);
  for (const p of ["p2", "p7", "p4"]) s.push(["two", p, "Left pinch. Right points at pin", 0, null]);
  s.push(["scale", "db2", "Both pinch: spread, then close", 0, null], ["wheel", "db2", "Both pinch: turn like a wheel", 0, null]);
  for (const u of ["da3", "dc1"]) s.push(["laim", u, "Left hand: point at the ring", 0, null]);
  for (const u of ["db4", "da2"]) s.push(["ltap", u, "Left hand: tap the ring", 0, null]);
  s.push(["far", "da1", "Step back. Point at the ring", 0, null], ["near", "dc3", "Lean in. Point at the ring", 0, null]);
  for (const g of ["select a group", "delete a piece", "combine pieces", "anything else"]) s.push(["idea", null, "Your gesture: " + g, 0, null]);
  s.push(["talk", null, "Talk with your hands", 10, null], ["rest", null, "Hands down. All done", 3, null]);
  return s;
})();
const TRAIL_KINDS = new Set(["trace", "slowtrace", "circle", "idea"]);
// ---------------------------------------------------------------- shapes and voice (Dec 19): every step says exactly what to do and what to say
// extra (6th field): shape steps {shape, hand, move, seq, mod}, voice steps {acts:[{w, at, pt, shape}], setup}
const X1 = [900, 560], X2 = [1000, 420];
const STEPS_SV = [
  ["intro", null, "Shapes and voice. Say done to start", 0, null, { coach: "I'll tell you what to do on every step. When the line turns green, say done." }],
  ["shape", null, "Point: index finger up, hold it", 0, null, { shape: "point" }],
  ["shape", null, "Peace sign: index and middle up", 0, null, { shape: "peace" }],
  ["shape", null, "Three up: index, middle and ring", 0, null, { shape: "three" }],
  ["shape", null, "Open palm, fingers spread", 0, null, { shape: "open" }],
  ["shape", null, "Fist", 0, null, { shape: "fist" }],
  ["shape", null, "Pinch: thumb and index firmly together", 0, null, { shape: "pinch" }],
  ["shapemove", null, "Peace sign, move it slowly around", 0, null, { shape: "peace", move: 700 }],
  ["shapemove", null, "Three up, move it slowly around", 0, null, { shape: "three", move: 700 }],
  ["shapemove", null, "Open palm, move it slowly around", 0, null, { shape: "open", move: 700 }],
  ["shapeseq", null, "Change: point, peace, three, palm", 0, null, { seq: ["point", "peace", "three", "open"] }],
  ["shape", null, "Left hand: peace sign", 0, null, { shape: "peace", hand: "L" }],
  ["shape", null, "Left hand: three up", 0, null, { shape: "three", hand: "L" }],
  ["shapemod", null, "Right hand points, left shows peace", 0, null, { shape: "peace", hand: "L", mod: true }],
  ["shapemod", null, "Right hand points, left open palm", 0, null, { shape: "open", hand: "L", mod: true }],
  ["shapetalk", null, "Talk with your hands. No shapes on purpose", 10, null, {}],
  ["intro", null, "Now voice. Point, then say the word", 0, null, { coach: "Point right on the piece first, then say the word. Say done to start." }],
  ["cmd", "da2", "Point at A2. Say: select", 0, null, { acts: [{ w: "select", at: "da2" }] }],
  ["cmd", "db3", "Point at B3, say delete. Then say undo", 0, null, { acts: [{ w: "delete", at: "db3" }, { w: "undo" }] }],
  ["cmd", null, "Point at the X. Say: add", 0, X1, { acts: [{ w: "add", pt: X1 }] }],
  ["cmd", "dc1", "Point at C1, say move. Point at X, say here", 0, X2, { acts: [{ w: "move", at: "dc1" }, { w: "here", pt: X2 }] }],
  ["cmd", "da3", "Select A3, select A4, then say combine", 0, null, { acts: [{ w: "select", at: "da3" }, { w: "select", at: "da4" }, { w: "combine" }] }],
  ["cmd", "g1", "Point at the big piece. Say: break out", 0, null, { setup: ["db1", "db2"], acts: [{ w: "break out", at: "g1" }] }],
  ["cmd", "db4", "Point at B4. Say: note, then a few words", 0, null, { acts: [{ w: "note", at: "db4" }] }],
  ["cmd", "dc2", "Fast: delete C2, then delete C3", 0, null, { acts: [{ w: "delete", at: "dc2" }, { w: "delete", at: "dc3" }] }],
  ["cmd", "da1", "Peace sign over A1. Say: select", 0, null, { acts: [{ w: "select", at: "da1", shape: "peace" }] }],
  ["voicetalk", null, "Talk normally, nothing should change", 12, null, {}],
  ["rest", null, "Hands down. All done", 3, null, {}],
];
// ---------------------------------------------------------------- Stark final drill (Dec 19): point is the cursor, voice does the rest
const SLIDES = { 1: { title: "Concept of the operation", lines: ["Phase 1: move to the line of departure", "Phase 2: seize the high ground", "Phase 3: consolidate and report"] },
  3: { title: "Timeline", lines: ["0500  Rehearsal", "0600  Line of departure", "0730  Objective secured"] } };
const CHEAT = "select \u00b7 move, here \u00b7 delete \u00b7 undo \u00b7 add \u00b7 merge \u00b7 break out \u00b7 label \u00b7 draw, stop \u00b7 zoom in, zoom out";
const STEPS_FINAL = [
  ["intro", null, "Stark final drill. Say done to start", 0, null, { board: 1, coach: "Point is your cursor. Your voice does the rest." }],
  ["cmd", null, "Say: next board", 0, null, { board: 1, acts: [{ w: "next board" }] }],
  ["cmd", "db2", "Point at B2. Say: select", 0, null, { acts: [{ w: "select", at: "db2" }] }],
  ["cmd", "db3", "Point at B3. Say: zoom in", 0, null, { acts: [{ w: "zoom in", near: "db3" }] }],
  ["cmd", null, "Say: zoom out", 0, null, { zoomed: "db3", acts: [{ w: "zoom out" }] }],
  ["cmd", "dc1", "Point at C1, say move. Point at X, say here", 0, X2, { acts: [{ w: "move", at: "dc1" }, { w: "here", pt: X2 }] }],
  ["cmd", "da4", "Point at A4, say delete. Then say undo", 0, null, { acts: [{ w: "delete", at: "da4" }, { w: "undo" }] }],
  ["cmd", null, "Point at the X. Say: add", 0, X1, { acts: [{ w: "add", pt: X1 }] }],
  ["cmd", "da1", "Select A1, select A2, then say merge", 0, null, { acts: [{ w: "select", at: "da1" }, { w: "select", at: "da2" }, { w: "combine" }] }],
  ["cmd", "g1", "Point at the big piece. Say: break out", 0, null, { setup: ["db1", "db2"], acts: [{ w: "break out", at: "g1" }] }],
  ["cmd", "db4", "Point at B4. Say: label, then a few words", 0, null, { acts: [{ w: "note", at: "db4" }] }],
  ["cmd", null, "Say draw at dot 1, trace it, say stop", 0, null, { acts: [{ w: "draw", near: "r0" }, { w: "stop" }] }],
  ["cmd", null, "Say: next board. Then say: last board", 0, null, { acts: [{ w: "next board" }, { w: "last board" }] }],
  ["cmd", "dc3", "Peace sign over C3. Say: select", 0, null, { acts: [{ w: "select", at: "dc3", shape: "peace" }] }],
  ["cmd", null, "Brief it your way. Any command works", 45, null, { acts: [], coach: CHEAT }],
  ["voicetalk", null, "Talk normally, nothing should change", 10, null, {}],
  ["rest", null, "Hands down. All done", 3, null, {}],
];
let STEPS = STEPS_FULL, MODE = "full";
const SHAPE_NAME = { point: "point", peace: "peace", three: "three up", open: "open palm", fist: "fist", pinch: "pinch", other: "no clear shape" };
const ACT_SAY = { select: "select", delete: "delete", undo: "undo", add: "add", move: "move", here: "here", combine: "combine", "break out": "break out", note: "note",
  "next board": "next board", "last board": "last board", "zoom in": "zoom in", "zoom out": "zoom out", draw: "draw", stop: "stop" };   // pinch leaves ink only where the step is drawing
function boxOf(ids) {
  const its = ids.map(item), pad = ids[0].startsWith("p") ? 30 : 70;
  return [Math.min(...its.map((i) => i.x)) - pad, Math.min(...its.map((i) => i.y)) - pad,
    Math.max(...its.map((i) => i.x)) + pad, Math.max(...its.map((i) => i.y)) + pad];
}

// ---------------------------------------------------------------- tracking pipeline (twin of phone.js, TUNE defaults)
const TUNE = { euro_mincut: 1.4, euro_beta: 6, euro_dcut: 1.0, pinch_on: 0.26, pinch_off: 0.32, curl_on: 0.85, curl_off: 0.95,
  debounce: 2, born_ms: 600 };
try { Object.assign(TUNE, JSON.parse(params.get("tune") || "{}")); } catch (_) {}
class OneEuro {
  constructor() { this.minCut = TUNE.euro_mincut; this.beta = TUNE.euro_beta; this.dCut = TUNE.euro_dcut; this.x = null; }
  alpha(cut, dt) { const r = 2 * Math.PI * cut * dt; return r / (r + 1); }
  f(x, t) {
    if (this.x === null) { this.x = x; this.dx = 0; this.t = t; return x; }
    const dt = Math.max(1e-3, (t - this.t) / 1000); this.t = t;
    const dx = (x - this.x) / dt;
    this.dx += this.alpha(this.dCut, dt) * (dx - this.dx);
    this.x += this.alpha(this.minCut + this.beta * Math.abs(this.dx), dt) * (x - this.x);
    return this.x;
  }
}
const d2 = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
function classify(lm, prev) {
  const size = d2(lm[0], lm[9]) || 1e-3, pinchR = d2(lm[4], lm[8]) / size;
  const ext = (tip, pip) => d2(lm[tip], lm[0]) > d2(lm[pip], lm[0]) * 1.12;
  const fold = (tip, mcp) => d2(lm[tip], lm[0]) / (d2(lm[mcp], lm[0]) || 1e-3);
  const folded = (tip, mcp) => fold(tip, mcp) < 1.08;
  const fIdx = ext(8, 6), fMid = ext(12, 10), fRing = ext(16, 14), fPinky = ext(20, 18);
  const allFolded = folded(8, 5) && folded(12, 9) && folded(16, 13) && folded(20, 17);
  const tight = fold(8, 5) < 0.92 && fold(12, 9) < 0.92 && fold(16, 13) < 0.95 && fold(20, 17) < 1.0;
  const was = prev === "pinch", cth = was ? TUNE.curl_off : TUNE.curl_on;
  const curled = fold(16, 13) < cth && fold(20, 17) < cth;
  const pinchOn = curled && (was ? pinchR < TUNE.pinch_off : pinchR < TUNE.pinch_on);
  if (tight || (prev === "fist" && allFolded)) return "fist";
  if (allFolded) return "rest";
  if (pinchOn && !folded(8, 5)) return "pinch";
  if (fIdx && !fMid && !fRing) return "point";
  return fIdx + fMid + fRing + fPinky >= 3 ? "open" : "other";
}
function anchor(lm, pose) {
  if (pose === "point") return lm[8];
  if (pose === "pinch") return { x: (lm[4].x + lm[8].x) / 2, y: (lm[4].y + lm[8].y) / 2 };
  return { x: (lm[5].x + lm[9].x) / 2, y: (lm[5].y + lm[9].y) / 2 };
}
function mapToTV(p) {
  const span = 0.75 - 0.4 * REACH / 100;
  return { x: (1 - p.x - (0.5 - span / 2)) / span, y: (p.y - (0.45 - span * 0.42)) / (span * 0.84) };
}
const tracks = {}, cur = {}, SH = {};
// finger count shapes: what each hand shows (needs 3 frames in a row to change)
function shapeOf(lm, pose) {
  const ext = (tip, pip) => d2(lm[tip], lm[0]) > d2(lm[pip], lm[0]) * 1.12;
  const i = ext(8, 6), m = ext(12, 10), r = ext(16, 14), p = ext(20, 18);
  if (pose === "pinch") return "pinch";
  if (pose === "fist" || pose === "rest") return "fist";
  if (i && m && r && p) return "open";
  if (i && m && r && !p) return "three";
  if (i && m && !r && !p) return "peace";
  if (i && !m && !r && !p) return "point";
  return "other";
}
function shapeTrack(k, lm, pose, t) {
  const raw = shapeOf(lm, pose), sh = SH[k] || (SH[k] = { shape: raw, since: t, cand: null, n: 0 });
  if (raw === sh.shape) sh.cand = null;
  else if (raw === sh.cand) { if (++sh.n >= 3) { sh.shape = raw; sh.since = t; sh.cand = null; } }
  else { sh.cand = raw; sh.n = 1; }
  sh.size = d2(lm[0], lm[9]); sh.edge = lm.some((q) => q.x < 0.02 || q.x > 0.98 || q.y < 0.02 || q.y > 0.98); sh.t = t; sh.raw = raw;
}
function handsFromResult(res, t) {
  const out = [], lms = res.landmarks || [];
  for (let i = 0; i < Math.min(2, lms.length); i++) {
    const lm = lms[i];
    let k = (res.handednesses?.[i]?.[0]?.categoryName || "Right")[0];
    if (out.some((h) => h.k === k)) k = k === "R" ? "L" : "R";
    const tr = tracks[k] || (tracks[k] = { fx: new OneEuro(), fy: new OneEuro(), pose: "other", cand: null, candN: 0,
      anchorPose: null, off: { x: 0, y: 0 }, last: null });
    let pose = classify(lm, tr.pose);
    shapeTrack(k, lm, pose, t);
    if (tr.born === undefined) tr.born = t;
    if (pose === "pinch" && tr.pose !== "pinch" && t - tr.born < TUNE.born_ms) pose = "other";
    if (pose !== tr.pose) {
      if (tr.cand === pose) tr.candN++; else { tr.cand = pose; tr.candN = 1; }
      if (tr.candN >= TUNE.debounce || tr.pose === "pinch") { tr.pose = pose; tr.cand = null; }
    } else tr.cand = null;
    const a = anchor(lm, tr.pose);
    if (tr.anchorPose !== tr.pose && tr.last) { tr.off = { x: tr.last.x - a.x, y: tr.last.y - a.y }; tr.anchorPose = tr.pose; }
    else if (!tr.last) tr.anchorPose = tr.pose;
    tr.off.x *= 0.82; tr.off.y *= 0.82;
    const raw = { x: a.x + tr.off.x, y: a.y + tr.off.y }; tr.last = raw;
    const m = mapToTV(raw), x = tr.fx.f(m.x, t), y = tr.fy.f(m.y, t);
    let sent = tr.pose === "other" ? "open" : tr.pose;
    if (y > 1.04 && sent !== "pinch" && !(sent === "fist" && tr.held)) sent = "rest";
    tr.held = sent === "fist";
    out.push({ k, x: Math.max(0, Math.min(1, x)), y: Math.max(0, Math.min(1, y)), pose: sent });
  }
  for (const k of Object.keys(tracks)) if (!out.some((h) => h.k === k)) { delete tracks[k]; delete SH[k]; }
  // engine side steadier cursor (CUR_SMOOTH_PX 90), for the display only
  for (const h of out) {
    let rx = h.x * W, ry = h.y * H; const c = cur[h.k];
    if (c && t - c.t < 350 && ry < H - 0.5) { const a = Math.min(1, 0.25 + Math.hypot(c.x - rx, c.y - ry) / 90); rx = c.x + a * (rx - c.x); ry = c.y + a * (ry - c.y); }
    cur[h.k] = { x: rx, y: ry, t, pose: ry >= H - 0.5 ? "rest" : h.pose };
  }
  for (const k of Object.keys(cur)) if (!out.some((h) => h.k === k)) delete cur[k];
  return out;
}

// ---------------------------------------------------------------- drawing
const cv = $("cv"), g = cv.getContext("2d");
let sc = 1, ox = 0, oy = 0;
// visible region of the 1920x1080 TV space: the board sheet plus the prompt strip above it, nothing else
const VX0 = 176, VX1 = 1744, VY0 = 0, VY1 = 1022;
function fit() {
  const dpr = window.devicePixelRatio || 1, bw = 92;              // right column holds the buttons
  cv.width = innerWidth * dpr; cv.height = innerHeight * dpr;
  const aw = (innerWidth - bw) * dpr, ah = cv.height;
  sc = Math.min(aw / (VX1 - VX0), ah / (VY1 - VY0));
  ox = (aw - (VX1 - VX0) * sc) / 2 - VX0 * sc; oy = (ah - (VY1 - VY0) * sc) / 2 - VY0 * sc;
}
addEventListener("resize", fit); fit();
const TEAL = "#0B6E78", CORAL = "#E0522B", INK = "#0E1C21";
function draw() {
  g.setTransform(1, 0, 0, 1, 0, 0); g.fillStyle = "#DCE6E8"; g.fillRect(0, 0, cv.width, cv.height);
  g.setTransform(sc, 0, 0, sc, ox, oy);
  g.fillStyle = "#FBFDFD"; g.fillRect(SX, SY, 1536, 864); g.strokeStyle = "#0B6E7840"; g.lineWidth = 2; g.strokeRect(SX, SY, 1536, 864);
  g.save(); g.translate(SX, SY);
  g.beginPath(); g.rect(0, 0, 1536, 864); g.clip();
  if (MODE === "final" && F.board !== 2) { drawSlide(F.board); g.restore(); drawOverlay(); return; }
  g.translate(768, 432); g.scale(F.view.s, F.view.s); g.translate(-F.view.cx, -F.view.cy);
  g.setLineDash([10, 12]); g.strokeStyle = "#5B6E73"; g.lineWidth = 4; g.beginPath();
  ROUTE.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.stroke(); g.setLineDash([]);
  ROUTE.forEach(([x, y], i) => {               // the route dots to tap
    const hit = !!F.dot[i], fl = hit && performance.now() - F.dot[i] < 600;
    g.fillStyle = hit ? CORAL : TEAL; g.beginPath(); g.arc(x, y, fl ? 17 : 12, 0, 7); g.fill();
    if (hit) { g.strokeStyle = "#fff"; g.lineWidth = 3; g.beginPath(); g.moveTo(x - 6, y); g.lineTo(x - 1, y + 5); g.lineTo(x + 7, y - 5); g.stroke(); }
  });
  const pnow = performance.now();
  for (const it of ITEMS) {
    if (F.gone.has(it.id)) continue;
    const p = F.pos[it.id] || it, sc2 = F.scale[it.id] || 1, rot = F.rot[it.id] || 0;
    const hot = F.flash[it.id] && pnow - F.flash[it.id] < 600, sel = F.sel.has(it.id), hov = F.hover === it.id;
    g.save(); g.translate(p.x, p.y); g.rotate(rot); g.scale(sc2, sc2);
    g.strokeStyle = hot ? CORAL : TEAL; g.lineWidth = hot || sel ? 5 : 3;
    if (it.group) {
      if (hov || sel || hot) { g.fillStyle = hot ? "#E0522B33" : "#0B6E7822"; g.fillRect(-80, -48, 160, 96); }
      g.strokeRect(-80, -48, 160, 96); g.beginPath(); g.moveTo(-80, -48); g.lineTo(80, 48); g.moveTo(80, -48); g.lineTo(-80, 48); g.stroke();
      g.beginPath(); g.moveTo(-14, -60); g.lineTo(-14, -74); g.moveTo(14, -60); g.lineTo(14, -74); g.stroke();
      g.fillStyle = INK; g.font = "28px 'Spline Sans Mono', monospace"; g.textAlign = "center"; g.fillText(it.label, 0, 82);
    } else if (it.unit) {
      if (hov || sel || hot) { g.fillStyle = hot ? "#E0522B33" : "#0B6E7822"; g.fillRect(-50, -32, 100, 64); }
      g.strokeRect(-50, -32, 100, 64);
      g.beginPath(); g.moveTo(-50, -32); g.lineTo(50, 32); g.moveTo(50, -32); g.lineTo(-50, 32); g.stroke();
      g.fillStyle = INK; g.font = "28px 'Spline Sans Mono', monospace"; g.textAlign = "center"; g.fillText(it.label, 0, 62);
    } else {
      if (hov || sel || hot) { g.fillStyle = hot ? "#E0522B44" : "#0B6E7833"; g.fillRect(-17, -17, 34, 34); }
      g.strokeRect(-13, -13, 26, 26); g.fillStyle = TEAL; g.fillRect(-5, -5, 10, 10);
    }
    g.restore();
  }
  for (const n of F.notes) {                  // spoken notes pinned where he pointed
    g.fillStyle = CORAL; g.beginPath(); g.arc(n.x, n.y, 12, 0, 7); g.fill();
    g.font = "30px 'Host Grotesk', sans-serif"; g.textAlign = "left"; const w = g.measureText(n.text).width + 28;
    g.fillStyle = "#0E1C21E8"; g.fillRect(n.x + 20, n.y - 54, w, 46); g.fillStyle = "#fff"; g.fillText(n.text, n.x + 34, n.y - 20);
  }
  // a box being drawn (one hand: pinch start to now, two hands: between the pinches)
  if (F.boxNow) { const [x0, y0, x1, y1] = F.boxNow; g.strokeStyle = TEAL; g.lineWidth = 4; g.setLineDash([12, 8]);
    g.fillStyle = "#0B6E7814"; g.fillRect(Math.min(x0, x1) - SX, Math.min(y0, y1) - SY, Math.abs(x1 - x0), Math.abs(y1 - y0));
    g.strokeRect(Math.min(x0, x1) - SX, Math.min(y0, y1) - SY, Math.abs(x1 - x0), Math.abs(y1 - y0)); g.setLineDash([]); }
  // target
  if (S.step) {
    const [kind, iid, , , dst] = S.step, it = iid && item(iid);
    g.strokeStyle = CORAL; g.lineWidth = 5;
    const nx = S.expect && S.expect[S.ei];
    if (nx) {
      const ti = nx.at && item(nx.at), tp = ti && (F.pos[nx.at] || ti);
      if (tp && !F.gone.has(nx.at)) { g.lineWidth = 4; g.beginPath(); g.arc(tp.x, tp.y, ti.group ? 108 : 74, 0, 7); g.stroke(); g.lineWidth = 5; }
      if (nx.near) { const [qx, qy] = nearXY(nx.near); g.lineWidth = 4; g.beginPath(); g.arc(qx, qy, nx.near[0] === "r" ? 34 : 74, 0, 7); g.stroke(); g.lineWidth = 5; }
      if (nx.pt) { const [dx, dy] = nx.pt; g.lineWidth = 6; g.beginPath(); g.moveTo(dx - 30, dy - 30); g.lineTo(dx + 30, dy + 30); g.moveTo(dx - 30, dy + 30); g.lineTo(dx + 30, dy - 30); g.stroke(); }
    } else if (kind === "cmd") { /* all done, no target */ }
    else if (it && !F.pos[iid]) { g.lineWidth = 4; g.beginPath(); g.arc(it.x, it.y, iid.startsWith("p") ? 28 : 74, 0, 7); g.stroke(); g.lineWidth = 5; }
    if (kind === "cmd") { /* targets drawn above */ }
    else if (dst && dst.box) { const [x0, y0, x1, y1] = S.box; g.setLineDash([16, 10]); g.strokeRect(x0, y0, x1 - x0, y1 - y0); g.setLineDash([]); }
    else if (dst) { const [dx, dy] = dst; g.lineWidth = 6; g.beginPath(); g.moveTo(dx - 30, dy - 30); g.lineTo(dx + 30, dy + 30); g.moveTo(dx - 30, dy + 30); g.lineTo(dx + 30, dy - 30); g.stroke(); }
  }
  for (const r of F.routes.concat(F.drawing ? [F.drawing] : [])) {   // routes drawn by voice: dotted, coral
    g.strokeStyle = CORAL; g.lineWidth = 6; g.setLineDash([4, 14]); g.lineCap = "round"; g.beginPath();
    r.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.stroke(); g.setLineDash([]); g.lineCap = "butt";
  }
  g.strokeStyle = "#0B6E78D0"; g.lineWidth = 5;
  for (const pts of Object.values(S.trail)) {
    g.beginPath(); let pen = false;
    for (const p of pts) { if (!p) { pen = false; continue; } if (pen) g.lineTo(p[0] - SX, p[1] - SY); else { g.moveTo(p[0] - SX, p[1] - SY); pen = true; } }
    g.stroke();
  }
  g.restore();
  drawOverlay();
}
function drawSlide(n) {
  const sl = SLIDES[n] || SLIDES[1];
  g.fillStyle = INK; g.font = "800 72px 'Funnel Display', sans-serif"; g.textAlign = "left"; g.fillText(sl.title, 90, 170);
  g.font = "44px 'Host Grotesk', sans-serif";
  sl.lines.forEach((l, i) => { g.fillStyle = TEAL; g.fillRect(90, 262 + i * 92, 14, 14); g.fillStyle = INK; g.fillText(l, 130, 280 + i * 92); });
  g.font = "28px 'Spline Sans Mono', monospace"; g.fillStyle = "#5B6E73"; g.fillText(`board ${n} of 3`, 90, 820);
}
function drawOverlay() {
  // prompt
  if (S.txt) {
    const x = SX, w = 1536;                    // same width as the board, sitting just above it
    g.fillStyle = "#0E1C21F2"; g.beginPath(); g.roundRect ? g.roundRect(x, 4, w, 106, 18) : g.rect(x, 4, w, 106); g.fill();
    g.textAlign = "left"; g.fillStyle = "#FF6A3D"; g.font = "34px 'Spline Sans Mono', monospace";
    if (S.n) g.fillText(`${S.n}/${STEPS.length}`, x + 26, 70);
    g.fillStyle = "#FFFFFFB0"; g.textAlign = "right"; g.fillText(S.hint || "", x + w - 26, 70);
    g.textAlign = "left"; g.fillStyle = S.ok ? "#7FE0C2" : "#fff";
    let fz = 58; g.font = `${fz}px 'Host Grotesk', sans-serif`;
    while (fz > 36 && g.measureText(S.txt).width > w - 170 - 230) { fz -= 2; g.font = `${fz}px 'Host Grotesk', sans-serif`; }   // never run into the hint
    g.fillText(S.txt, x + 170, 78);
  }
  // coach line inside the top of the board: what to do next, what it sees, what went wrong
  if (S.coach && S.step) {
    let cz = 44; g.font = `${cz}px 'Host Grotesk', sans-serif`; g.textAlign = "left";
    while (cz > 28 && g.measureText(S.coach).width > 1452) { cz -= 2; g.font = `${cz}px 'Host Grotesk', sans-serif`; }
    const w = Math.min(1500, g.measureText(S.coach).width + 48);
    g.fillStyle = S.coachOk ? "#0B6E78" : (S.coachWarn ? "#E0522B" : "#FFFFFF"); g.beginPath();
    g.roundRect ? g.roundRect(SX + 18, SY + 16, w, 70, 16) : g.rect(SX + 18, SY + 16, w, 70); g.fill();
    g.fillStyle = S.coachOk || S.coachWarn ? "#fff" : INK; g.fillText(S.coach, SX + 42, SY + 66);
  }
  if (MODE !== "full" && S.step) {             // what each hand shows right now
    g.font = "30px 'Spline Sans Mono', monospace"; g.textAlign = "right";
    const parts = Object.entries(SH).map(([k, v]) => (k === "L" ? "left " : "right ") + (SHAPE_NAME[v.shape] || v.shape));
    g.fillStyle = TEAL; g.fillText(parts.length ? "I see: " + parts.join(" \u00b7 ") : "I see: no hands", SX + 1536 - 16, SY + 864 + 32);
  }
  // cursors
  for (const c of Object.values(cur)) {
    if (c.pose === "rest" || c.y > SY + 874 || c.x < SX - 10 || c.x > SX + 1546) continue;   // off the board: no cursor
    if (c.pose === "fist") {                    // closed hand: a ring, not a blob
      g.strokeStyle = CORAL; g.lineWidth = 6; g.beginPath(); g.arc(c.x, c.y, 22, 0, 7); g.stroke();
      continue;
    }
    g.fillStyle = c.pose === "pinch" ? CORAL : "#FF6A3D";
    g.globalAlpha = 0.9; g.beginPath(); g.arc(c.x, c.y, c.pose === "pinch" ? 13 : 18, 0, 7); g.fill(); g.globalAlpha = 1;
    g.strokeStyle = "#fff"; g.lineWidth = 3; g.stroke();
  }
  g.fillStyle = "#0B6E78"; g.font = "26px 'Spline Sans Mono', monospace"; g.textAlign = "left";
  g.fillText(`tracking ${FPS.fps} fps \u00b7 stalls ${FPS.stalls}`, SX + 12, SY + 864 + 30);
  if (S.heard && performance.now() - S.heardT < (MODE !== "full" ? 2500 : 1500)) {
    g.fillStyle = TEAL; g.font = MODE !== "full" ? "30px 'Spline Sans Mono', monospace" : "22px 'Spline Sans Mono', monospace"; g.textAlign = "left"; g.fillText("heard: " + (S.heard.length > 30 ? S.heard.slice(0, 29) + "\u2026" : S.heard), SX + 480, SY + 864 + 32);
  }
}

// ---------------------------------------------------------------- run state + recording
const S = { step: null, txt: "", hint: "", n: 0, ok: false, trail: {}, sig: null, upT: 0, wasUp: false, heard: "", heardT: 0,
  coach: "", coachOk: false, coachWarn: false, coachHold: 0, expect: null, ei: 0, done: false, svStat: null };
const REC = { t0: 0, frames: [], steps: [], chunks: [], mime: "", rec: null, voice: [], speech: [] };
const now = () => (performance.now() - REC.t0) / 1000;
let stream = null, lmk = null, running = false;
const FPS = { n: 0, t0: performance.now(), last: 0, fps: 0, stalls: 0, log: [] };

async function start() {
  listen();
  $("go2").disabled = true; $("go3").disabled = true;                                    // speech must start inside the tap (iOS)
  $("go").disabled = true; $("msg").textContent = "Starting the camera\u2026";
  try {
    stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "user", width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 30 } }, audio: false });
  } catch (e) { $("msg").textContent = "No camera. Tap Allow when Safari asks."; $("go").disabled = false; $("go2").disabled = false; $("go3").disabled = false; return; }
  const v = $("video"); v.srcObject = stream; await v.play();
  $("msg").textContent = "Loading hand tracking\u2026";
  const files = await FilesetResolver.forVisionTasks(BASE + "mp/wasm");
  const opts = (delegate) => ({ baseOptions: { modelAssetPath: BASE + "mp/hand_landmarker.task", delegate }, runningMode: "VIDEO", numHands: 2,
    minHandDetectionConfidence: 0.6, minHandPresenceConfidence: 0.5, minTrackingConfidence: 0.5 });
  try { lmk = await HandLandmarker.createFromOptions(files, opts("GPU")); } catch (_) { lmk = await HandLandmarker.createFromOptions(files, opts("CPU")); }
  try { await navigator.wakeLock?.request("screen"); } catch (_) {}
  REC.t0 = performance.now();
  const mime = ["video/mp4", "video/webm;codecs=vp8", "video/webm"].find((m) => window.MediaRecorder && MediaRecorder.isTypeSupported(m)) || "";
  try {
    REC.rec = new MediaRecorder(stream, mime ? { mimeType: mime, videoBitsPerSecond: 1000000 } : {});
    REC.mime = REC.rec.mimeType || mime;
    REC.rec.ondataavailable = (e) => e.data && e.data.size && REC.chunks.push(e.data);
    REC.rec.start(2000); REC.vt0 = v.currentTime;
  } catch (_) { REC.rec = null; }
  $("start").hidden = true; $("bar").hidden = false; running = true;
  loop(); run();
}

function loop() {
  if (!running) return;
  const v = $("video"), t = performance.now();
  if (window.__feedRes || (v.readyState >= 2 && v.currentTime !== loop.lastV)) {   // __feedRes: rig replay
    loop.lastV = v.currentTime;
    const res = window.__feedRes ? window.__feedRes(t) : lmk.detectForVideo(v, t);   // __feedRes: rig replays real hand takes
    if (res) track(res, v, t);
  }
  draw();
  if (v.requestVideoFrameCallback && !window.__feedRes) v.requestVideoFrameCallback(loop); else requestAnimationFrame(loop);
}
function track(res, v, t) {
  {
    const hands = handsFromResult(res, t);
    REC.frames.push({ t: +now().toFixed(4), pt: Math.round(t), vt: +(v.currentTime - (REC.vt0 || 0)).toFixed(3),
      lm: (res.landmarks || []).map((l) => l.map((p) => [+p.x.toFixed(4), +p.y.toFixed(4), +p.z.toFixed(4)])),
      hd: (res.handednesses || []).map((h) => [h?.[0]?.categoryName || "", +(h?.[0]?.score || 0).toFixed(3)]),
      in: hands.map(({ k, x, y, pose }) => ({ k, x: +x.toFixed(4), y: +y.toFixed(4), pose, sh: SH[k] ? SH[k].shape : null })) });
    onHands(t);
    // tracking rate and stalls (the mirroring test: does tracking keep up while the screen is mirrored)
    FPS.n++; if (FPS.last && t - FPS.last > 250) FPS.stalls++; FPS.last = t;
    if (t - FPS.t0 > 1000) { FPS.fps = Math.round(FPS.n * 1000 / (t - FPS.t0)); FPS.log.push([+now().toFixed(1), FPS.fps, FPS.stalls]); FPS.n = 0; FPS.t0 = t; }
  }
}
// hand feed used by the rig (no camera): window.__drill.feed(hands)
// ---------------------------------------------------------------- what his hands do on the board (local, simple, never zooms)
const F = { pos: {}, scale: {}, rot: {}, flash: {}, dot: {}, sel: new Set(), hover: null, boxNow: null, hist: {}, held: {}, two: null,
  gone: new Set(), notes: [], undo: [], hovHist: [], moving: null, view: { s: 1, cx: 768, cy: 432 }, board: 2, routes: [], drawing: null };
function resetF() {
  Object.assign(F, { pos: {}, scale: {}, rot: {}, flash: {}, dot: {}, sel: new Set(), hover: null, boxNow: null, held: {}, two: null,
    gone: new Set(), notes: [], undo: [], hovHist: [], moving: null, view: { s: 1, cx: 768, cy: 432 }, routes: [], drawing: null });
  for (let j = ITEMS.length - 1; j >= 0; j--) if (ITEMS[j].added) ITEMS.splice(j, 1);
}
const toB = (x, y) => [(x - SX - 768) / F.view.s + F.view.cx, (y - SY - 432) / F.view.s + F.view.cy];
function pieceAt(x, y, near = 0) {
  if (MODE === "final" && F.board !== 2) return null;
  const [bx, by] = toB(x, y); let best = null;
  for (const it of ITEMS) {
    if (F.gone.has(it.id)) continue;
    const p = F.pos[it.id] || it, [dx, dy, w, h] = it.hit;
    if (bx >= p.x + dx && bx <= p.x + dx + w && by >= p.y + dy && by <= p.y + dy + h) {
      const d = Math.hypot(bx - p.x, by - p.y); if (!best || d < best[0]) best = [d, it.id];
    }
  }
  if (!best && near) for (const it of ITEMS) {      // a grab may land just off the piece: take the closest within reach
    if (F.gone.has(it.id)) continue;
    const p = F.pos[it.id] || it, d = Math.hypot(bx - p.x, by - p.y);
    if (d < near && (!best || d < best[0])) best = [d, it.id];
  }
  return best && best[1];
}
function feedback(t) {
  const kind = S.step && S.step[0];
  const live = Object.entries(cur);
  for (const [k, c] of live) {
    const h = (F.hist[k] = F.hist[k] || []); h.push([t, c.x, c.y]); while (h.length && t - h[0][0] > 400) h.shift();
  }
  for (const k of Object.keys(F.hist)) if (!cur[k]) { delete F.hist[k]; endHold(k, t); }
  const pt = live.find(([, c]) => c.pose === "point" || c.pose === "open");
  F.hover = pt ? pieceAt(pt[1].x, pt[1].y) : null;
  const pinching = live.filter(([, c]) => c.pose === "pinch");
  if (pinching.length === 2 && ["box2", "scale", "wheel"].includes(kind)) {
    const [[, a], [, b]] = pinching;
    if (kind === "box2") F.boxNow = [a.x, a.y, b.x, b.y];
    else {
      const d = Math.hypot(b.x - a.x, b.y - a.y), ang = Math.atan2(b.y - a.y, b.x - a.x);
      if (!F.two) F.two = { d, ang, s: F.scale[S.step[1]] || 1, r: F.rot[S.step[1]] || 0 };
      if (kind === "scale") F.scale[S.step[1]] = Math.max(0.4, Math.min(3, F.two.s * d / F.two.d));
      else F.rot[S.step[1]] = F.two.r + ang - F.two.ang;
    }
    for (const [k] of pinching) F.held[k] = F.held[k] || { two: true };
    return;
  }
  F.two = null;
  for (const [k, c] of live) {
    const grabPose = kind === "fist" ? "fist" : "pinch";
    const on = c.pose === grabPose || (c.pose === "pinch" && grabPose === "pinch");
    const H0 = F.held[k];
    if (on && !H0) {
      const back = (F.hist[k] || []).find((q) => t - q[0] <= 120) || [t, c.x, c.y];   // aim from just before the close
      const id = pieceAt(back[1], back[2], ["drag", "fist"].includes(kind) ? 90 : 0);
      const it = id && item(id), p = id && (F.pos[id] || it);
      F.held[k] = { t0: t, x0: back[1], y0: back[2], id, off: p ? [p.x - (c.x - SX), p.y - (c.y - SY)] : null, moved: 0 };
    } else if (on && H0 && !H0.two) {
      H0.moved = Math.max(H0.moved, Math.hypot(c.x - H0.x0, c.y - H0.y0));
      if (H0.id && ["drag", "fist", "idea"].includes(kind) && H0.moved > 25) F.pos[H0.id] = { x: c.x - SX + H0.off[0], y: c.y - SY + H0.off[1] };
      if (kind === "box1") F.boxNow = [H0.x0, H0.y0, c.x, c.y];
    } else if (!on && H0) endHold(k, t, c);
  }
}
function endHold(k, t, c) {
  const H0 = F.held[k]; if (!H0) return; delete F.held[k];
  const kind = S.step && S.step[0];
  if (H0.two) { if (kind === "box2" && F.boxNow) selectBox(); return; }
  const tap = t - H0.t0 < 2000 && H0.moved < 110;
  if (tap && kind === "routept") {
    let bi = -1, bd = 60; ROUTE.forEach(([x, y], i) => { const d = Math.hypot(H0.x0 - SX - x, H0.y0 - SY - y); if (d < bd) { bd = d; bi = i; } });
    if (bi >= 0) F.dot[bi] = performance.now();
  } else if (tap && H0.id && ["tap", "pin", "double", "ltap", "idea", "aim", "laim", "far", "near"].includes(kind)) {
    F.flash[H0.id] = performance.now(); F.sel = new Set([H0.id]);   // only where a tap is the move (a held left pinch is not a tap)
  }
  if (kind === "box1" && F.boxNow) selectBox();
}
function selectBox() {
  const [x0, y0, x1, y1] = F.boxNow, ax = Math.min(x0, x1) - SX, bx = Math.max(x0, x1) - SX, ay = Math.min(y0, y1) - SY, by = Math.max(y0, y1) - SY;
  F.sel = new Set(ITEMS.filter((it) => { const p = F.pos[it.id] || it; return p.x >= ax && p.x <= bx && p.y >= ay && p.y <= by; }).map((it) => it.id));
}

// ---------------------------------------------------------------- shapes and voice: coaching, success checks, spoken commands
const SV = { hold: 0, holdT: 0, moved: 0, kept: 0, seen: 0, lastXY: null, seqI: 0, seqT: 0, talk: {}, coachT: 0 };
function svReset() { Object.assign(SV, { hold: 0, holdT: 0, moved: 0, kept: 0, seen: 0, lastXY: null, seqI: 0, seqT: 0, talk: {}, coachT: 0 }); }
function coach(txt, kind = "") { S.coach = txt; S.coachOk = kind === "ok"; S.coachWarn = kind === "warn"; }
const TIPS = {
  point: { peace: "Fold your middle finger down", other: "Only the index finger up, curl the rest", open: "Curl the other fingers in", three: "Fold middle and ring down" },
  peace: { point: "Lift your middle finger too, make a V", three: "Fold your ring finger down", open: "Fold ring and pinky down", other: "Index and middle up, spread in a V" },
  three: { peace: "Lift your ring finger too", open: "Fold your pinky down", point: "Lift middle and ring too", other: "Index, middle and ring up, pinky down" },
  open: { three: "Lift your pinky too", peace: "Lift ring and pinky too", other: "Spread all fingers wide, palm to the camera", point: "Open your whole hand" },
  fist: { other: "Close all fingers tight", open: "Close your hand", point: "Fold your index finger too" },
  pinch: { other: "Touch thumb and index tip firmly, curl the rest", point: "Bring your thumb onto your index tip", open: "Curl ring and pinky, then pinch" },
};
function svHand(want) { return want === "L" ? SH.L : (SH.R || (!SH.L ? null : null)); }
function handIssue(sh) {
  if (!sh) return "I can't see that hand. Raise it into view";
  if (sh.edge) return "Part of your hand is off camera. Move it to the middle";
  if (sh.size < 0.09) return "Your hand looks small. Come closer or make it bigger";
  return null;
}
function svTick(t) {
  const st = S.step; if (!st || MODE === "full") return;
  const [kind, , , , , ex] = st, X = ex || {};
  if (S.done) return;
  if (kind === "shape" || kind === "shapemod") {
    const sh = X.hand === "L" ? SH.L : SH.R, rp = kind === "shapemod" ? SH.R : null;
    const issue = handIssue(sh) || (kind === "shapemod" && (!rp ? "Bring your right hand up and point" : null));
    const good = !issue && sh.shape === X.shape && (!rp || rp.shape === "point");
    if (good) { if (!SV.hold) SV.hold = t; const h = (t - SV.hold) / 1000; coach(h >= 1.5 ? "Got it. Say done" : `Hold it\u2026 ${h.toFixed(1)} s`, h >= 1.5 ? "ok" : ""); if (h >= 1.5) S.done = true; }
    else {
      SV.hold = 0;
      if (!SV.bad) SV.bad = t;
      const tip = issue || (kind === "shapemod" && rp && rp.shape !== "point" ? "Right hand: index finger only" : (TIPS[X.shape] || {})[sh.shape] || TIPS[X.shape].other);
      if (t - SV.bad > 900) coach(tip, "warn");
    }
    if (good) SV.bad = 0;
  } else if (kind === "shapemove") {
    const sh = SH.R, c = cur.R, issue = handIssue(sh);
    if (issue) { coach(issue, "warn"); return; }
    SV.seen++; if (sh.shape === X.shape) SV.kept++;
    if (c && SV.lastXY) SV.moved += Math.hypot(c.x - SV.lastXY[0], c.y - SV.lastXY[1]);
    SV.lastXY = c ? [c.x, c.y] : null;
    const pct = Math.round(100 * SV.kept / SV.seen);
    if (sh.shape !== X.shape) coach((TIPS[X.shape] || {})[sh.shape] || "Keep the " + SHAPE_NAME[X.shape], "warn");
    else coach(`Keep moving\u2026 ${Math.min(100, Math.round(100 * SV.moved / X.move))}%  (shape held ${pct}%)`);
    if (SV.moved >= X.move) { S.done = true; coach(`Got it, shape held ${pct}%. Say done`, "ok"); S.svStat = { kept_pct: pct }; }
  } else if (kind === "shapeseq") {
    const sh = SH.R, want = X.seq[SV.seqI];
    if (handIssue(sh)) { coach(handIssue(sh), "warn"); return; }
    if (sh.shape === want) { if (!SV.seqT) SV.seqT = t; if (t - SV.seqT > 400) { SV.seqI++; SV.seqT = 0; } }
    else SV.seqT = 0;
    if (SV.seqI >= X.seq.length) { S.done = true; coach("Got all four. Say done", "ok"); }
    else coach(`Now: ${SHAPE_NAME[X.seq[SV.seqI]]}   (${SV.seqI} of ${X.seq.length})`);
  } else if (kind === "shapetalk" || kind === "voicetalk") {
    SV.prev = SV.prev || {};
    for (const [k, v] of Object.entries(SH)) { if (SV.prev[k] !== v.shape && ["peace", "three", "point"].includes(v.shape)) SV.talk[v.shape] = (SV.talk[v.shape] || 0) + 1; SV.prev[k] = v.shape; }
    S.svStat = { shapes_seen: SV.talk };
    coach(kind === "shapetalk" ? "Just talk and move like normal" : "Talk about anything. Don't say the command words");
  } else if (kind === "cmd") {
    const nx = S.expect[S.ei];
    if (!nx) return;
    if (!S.coachHold || t > S.coachHold) coach(actLine(nx));
  }
}
function nearXY(n) { if (n[0] === "r") return ROUTE[+n.slice(1)]; const it = item(n); return [it.x, it.y]; }
function actLine(a) {
  if (a.near) return `Point at ${a.near[0] === "r" ? "the first route dot" : item(a.near).label}, say \u201c${ACT_SAY[a.w]}\u201d`;
  const where = a.at ? (a.at === "g1" ? "the big piece" : item(a.at)?.label || a.at.toUpperCase()) : (a.pt ? "the X" : null);
  const say = "\u201c" + ACT_SAY[a.w] + "\u201d";
  if (a.w === "note") return `Point at ${where}, say ${say} then your words`;
  return where ? `Point at ${where}${a.shape ? " with a " + SHAPE_NAME[a.shape] : ""}, say ${say}` : `Say ${say}`;
}
// pointer cursor history, so a command lands on what he was pointing at when he started the word
function hovTrack(t) {
  const c = Object.entries(cur).find(([, q]) => q.pose !== "rest"); if (!c) return;
  if (F.drawing) { const [bx, by] = toB(c[1].x, c[1].y), l = F.drawing[F.drawing.length - 1];
    const d = Math.hypot(bx - l[0], by - l[1]); if (d > 14) F.drawing.push([l[0] + (bx - l[0]) * 0.6, l[1] + (by - l[1]) * 0.6]); }
  F.hovHist.push([t, pieceAt(c[1].x, c[1].y, 40), c[1].x, c[1].y, SH[c[0]] ? SH[c[0]].shape : null]);
  while (F.hovHist.length && t - F.hovHist[0][0] > 2500) F.hovHist.shift();
}
const LOOKBACK = [700, 150];                  // ms before the word was recognized
function aimAt(t) {
  const w = F.hovHist.filter((h) => t - h[0] <= LOOKBACK[0] && t - h[0] >= LOOKBACK[1]), cnt = {};
  for (const h of w) if (h[1]) cnt[h[1]] = (cnt[h[1]] || 0) + 1;
  const id = Object.entries(cnt).sort((a, b) => b[1] - a[1])[0]?.[0] || null;
  const last = w[w.length - 1] || F.hovHist[F.hovHist.length - 1];
  const shapes = {}; for (const h of w) if (h[4]) shapes[h[4]] = (shapes[h[4]] || 0) + 1;
  const shape = Object.entries(shapes).sort((a, b) => b[1] - a[1])[0]?.[0] || null;
  return { id, x: last ? last[2] : null, y: last ? last[3] : null, shape, now: F.hover };
}
let gN = 0;
function makeGroup(ids, id) {
  const ps = ids.map((i) => F.pos[i] || item(i)), x = ps.reduce((a, p) => a + p.x, 0) / ps.length, y = ps.reduce((a, p) => a + p.y, 0) / ps.length;
  const g1 = { id: id || "g" + ++gN, label: ids.map((i) => item(i).label).join("+"), x, y, hit: [-90, -60, 180, 150], unit: true, group: true, added: true, members: ids };
  ITEMS.push(g1); ids.forEach((i) => F.gone.add(i)); return g1;
}
function command(w, text) {
  const t = performance.now(), a = aimAt(t), nx = S.expect ? S.expect[S.ei] : null;
  const ev = { t: +now().toFixed(3), w, text: text || null, aim: a.id, aim_now: a.now, x: a.x && Math.round(a.x), y: a.y && Math.round(a.y), shape: a.shape, step: S.n, want: nx || null, ok: false };
  REC.voice.push(ev);
  S.heard = w + (text ? ": " + text : ""); S.heardT = t;
  if (MODE === "full" || !S.step || S.step[0] !== "cmd") return;
  const [bx, by] = a.x != null ? toB(a.x, a.y) : [null, null];
  let did = null;
  if (w === "select") { if (a.id) { F.sel.add(a.id); F.flash[a.id] = t; did = a.id; } }
  else if (w === "delete") { const id = a.id || [...F.sel][0]; if (id) { F.gone.add(id); F.sel.delete(id); F.undo.push(["del", id]); did = id; } }
  else if (w === "undo") { const u = F.undo.pop(); if (u && u[0] === "del") { F.gone.delete(u[1]); did = "undo"; } else if (u && u[0] === "add") { F.gone.add(u[1]); did = "undo"; } }
  else if (w === "add") { if (a.x != null) { const n = { id: "n" + ++gN, label: "NEW", x: bx, y: by, hit: [-58, -42, 116, 114], unit: true, added: true }; ITEMS.push(n); F.undo.push(["add", n.id]); F.flash[n.id] = t; did = [bx, by]; } }
  else if (w === "move") { if (a.id) { F.moving = a.id; F.flash[a.id] = t; did = a.id; } }
  else if (w === "here") { if (F.moving && a.x != null) { F.pos[F.moving] = { x: bx, y: by }; F.flash[F.moving] = t; F.moving = null; did = [bx, by]; } }
  else if (w === "combine") { const ids = [...F.sel].filter((i) => !F.gone.has(i)); if (ids.length >= 2) { const g1 = makeGroup(ids); F.sel = new Set([g1.id]); did = g1.id; } }
  else if (w === "break out") { const id = a.id; const g1 = id && item(id); if (g1 && g1.group) { g1.members.forEach((i) => F.gone.delete(i)); ITEMS.splice(ITEMS.indexOf(g1), 1); did = id; } }
  else if (w === "next board") { if (F.board < 3) { F.board++; F.view = { s: 1, cx: 768, cy: 432 }; did = "board" + F.board; } }
  else if (w === "last board") { if (F.board > 1) { F.board--; F.view = { s: 1, cx: 768, cy: 432 }; did = "board" + F.board; } }
  else if (w === "zoom in") { if (a.x != null) { const ns = Math.min(4, F.view.s * 1.8); F.view = { s: ns, cx: bx, cy: by }; did = [bx, by]; } }
  else if (w === "zoom out") { const ns = Math.max(1, F.view.s / 1.8); F.view = ns === 1 ? { s: 1, cx: 768, cy: 432 } : { ...F.view, s: ns }; did = "out"; }
  else if (w === "reset view") { F.view = { s: 1, cx: 768, cy: 432 }; did = "reset"; }
  else if (w === "draw") { if (a.x != null) { F.drawing = [[bx, by]]; did = [bx, by]; } }
  else if (w === "stop") { if (F.drawing) { if (F.drawing.length > 1) F.routes.push(F.drawing); ev.route_pts = F.drawing.length; F.drawing = null; did = "stop"; } }
  else if (w === "note") { if (a.x != null) { F.notes.push({ x: bx, y: by, text: text || "(no words)", on: a.id }); did = a.id || [bx, by]; } }
  ev.did = did;
  if (!nx) return;
  let ok = nx.w === w;
  if (ok && nx.at) ok = nx.at === "g1" ? !!(did && String(did).startsWith("g")) : did === nx.at || (w === "delete" && did === nx.at);
  if (ok && nx.pt) ok = Array.isArray(did) && Math.hypot(did[0] - nx.pt[0], did[1] - nx.pt[1]) < 110;
  if (ok && nx.shape) ok = a.shape === nx.shape;
  if (ok && nx.near) { const q = nearXY(nx.near); ok = Array.isArray(did) && Math.hypot(did[0] - q[0], did[1] - q[1]) < 120; }
  if (ok && nx.at && w === "select") ok = did === nx.at;
  ev.ok = ok;
  if (ok) {
    S.ei++;
    if (S.ei >= S.expect.length) { S.done = true; coach("That worked. Say done", "ok"); S.coachHold = 0; }
    else { coach("Good. " + actLine(S.expect[S.ei]), "ok"); S.coachHold = performance.now() + 1600; }
  } else {
    let why;
    if (nx.w !== w) why = `I heard \u201c${w}\u201d. This one is ${actLine(nx).toLowerCase()}`;
    else if (nx.shape && a.shape !== nx.shape) why = `I saw ${SHAPE_NAME[a.shape] || "no shape"}. Make a ${SHAPE_NAME[nx.shape]} and say it again`;
    else if (nx.at && !a.id) why = "Nothing was under your finger. Point right on it, then say it again";
    else if (nx.at) why = `That landed on ${item(a.id)?.label || "another piece"}. Point right on ${nx.at === "g1" ? "the big piece" : item(nx.at).label} and say it again`;
    else if (nx.near) why = "That was off target. Point right on it and say it again";
    else why = "That missed the X. Point right on it and say it again";
    coach(why, "warn"); S.coachHold = performance.now() + 3500;
    if (did && !["select", "move"].includes(w)) { /* leave it, he can say undo */ }
  }
}

function onHands(t) {
  feedback(t);
  hovTrack(performance.now()); svTick(performance.now());
  const cs = Object.values(cur);
  if (cs.some((c) => c.pose !== "rest" && c.y < H * 0.97)) { S.upT = performance.now(); S.wasUp = true; }
  if (S.trailOn) for (const [k, c] of Object.entries(cur)) {
    const tr = (S.trail[k] = S.trail[k] || []), last = tr[tr.length - 1];
    if (c.pose === "pinch") {
      if (last && Math.hypot(c.x - last[0], c.y - last[1]) > 120) tr.push(null);   // a jump starts a new stroke, never a long line
      tr.push([c.x, c.y]);
    } else if (last) tr.push(null);                                                  // letting go ends the stroke
  }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function run() {
  let i = 0;
  while (i < STEPS.length && running) {
    const st = STEPS[i], [kind, iid, txt, dur, dst] = st, it = iid && item(iid);
    const ex = st[5] || {};
    S.step = st; S.box = dst && dst.box ? boxOf(dst.box) : null; S.txt = txt; S.n = i + 1; S.ok = false;
    S.hint = dur ? "starts on its own" : "say done"; S.trail = {}; S.trailOn = TRAIL_KINDS.has(kind); resetF();
    svReset(); S.done = false; S.svStat = null; S.coachHold = 0; S.expect = ex.acts || null; S.ei = 0;
    coach(MODE !== "full" ? (ex.coach || (S.expect && S.expect[0] ? actLine(S.expect[0]) : "")) : "");
    if (MODE === "final") { F.board = ex.board || 2; if (ex.zoomed) { const z = item(ex.zoomed); F.view = { s: 1.8, cx: z.x, cy: z.y }; } }
    if (ex.setup) makeGroup(ex.setup, "g1");
    S.sig = null; S.wasUp = false; S.upT = 0;
    const tShow = now();
    await sleep(1000 / SPEED);
    let tGo = now();
    if (!["away", "intro"].includes(kind) && !dur) { while (!S.wasUp && S.sig === null && now() - tShow < 120) await sleep(50); tGo = now(); }
    let how = "timer";
    if (dur) {
      const end = tGo + dur / SPEED;
      while (now() < end && S.sig === null) { S.hint = Math.ceil(end - now()) + " s"; await sleep(50); }
    } else {
      for (;;) {
        if (S.sig !== null) { how = "voice"; break; }
        if (MODE === "full" && kind !== "intro" && S.wasUp && now() - tGo > 1 && performance.now() - S.upT > 1500 / SPEED) { how = "hands down"; break; }
        if (now() - tShow > 180) { how = "timeout"; break; }
        await sleep(50);
      }
    }
    if (F.drawing) { if (F.drawing.length > 1) { F.routes.push(F.drawing); REC.voice.push({ t: +now().toFixed(3), w: "stop", auto: true, step: S.n, route_pts: F.drawing.length }); } F.drawing = null; if (S.expect && S.expect[S.ei] && S.expect[S.ei].w === "stop") { S.ei++; S.done = S.ei >= S.expect.length; } }
    const sig = S.sig || "next";
    if (sig === "stop") break;
    if (kind !== "intro") {
      const box = S.box ? { box: S.box, ids: dst.box } : dst;
      REC.steps.push({ t: +tGo.toFixed(4), t_show: +tShow.toFixed(4), t_done: +now().toFixed(4), step: i + 1, kind, id: iid, txt,
        dur: +(now() - tGo).toFixed(2), how, sig, bx: it ? it.x : null, by: it ? it.y : null,
        sx: it ? it.x + SX : null, sy: it ? it.y + SY : null, hit: it ? it.hit : null, dst: box || null, view: [1.0, SX, SY],
        mode: MODE, ex: st[5] || null, success: S.done, acts_ok: S.expect ? S.ei : null, stat: S.svStat });
    }
    if (sig === "again") continue;
    if (sig === "back") { i = Math.max(0, i - 1); continue; }
    S.txt = sig === "skip" ? "Skipped" : "Got it"; S.ok = true; S.hint = ""; S.step = null; S.trail = {}; coach("");
    await sleep(350 / SPEED); resetF();
    await sleep(500 / SPEED);
    i++;
  }
  finish();
}

function signal(w) { S.sig = w; }
for (const b of document.querySelectorAll("[data-s]")) b.onclick = () => signal(b.dataset.s);

// ---------------------------------------------------------------- voice on the phone mic (Safari speech, on device where iOS allows)
const WORDS = [["one more time", "again"], ["do it again", "again"], ["go back", "back"], ["skip it", "skip"], ["got it", "next"],
  ["done", "next"], ["yes", "next"], ["yeah", "next"], ["next", "next"], ["ready", "next"], ["again", "again"], ["skip", "skip"], ["back", "back"]];
// spoken commands (point and say). "break out" is two words, "note" takes the words after it until he pauses
const CMDS = [["next board", "next board"], ["next slide", "next board"], ["last board", "last board"], ["previous board", "last board"],
  ["go back a board", "last board"], ["zoom in", "zoom in"], ["zoom out", "zoom out"], ["reset view", "reset view"], ["draw", "draw"], ["stop", "stop"],
  ["merge", "combine"], ["label", "note"], ["break it out", "break out"], ["break out", "break out"], ["breakout", "break out"], ["break", "break out"],
  ["whole view", "reset view"], ["select", "select"], ["this one", "select"], ["delete", "delete"],
  ["remove", "delete"], ["undo", "undo"], ["add", "add"], ["move", "move"], ["here", "here"], ["combine", "combine"], ["note", "note"]];
const NOTE_PAUSE = 1400;
function hear(words, final, j) {
  // words: whole transcript of result j so far. Commands are taken once each, in order, from the new words only.
  REC.speech.push([+now().toFixed(3), j, final ? 1 : 0, words]);
  const ws = words.split(/\s+/).filter(Boolean), st = hear.st[j] || (hear.st[j] = { used: 0, note: null });
  if (st.note) {                              // collecting the words of a note
    st.note.text = ws.slice(st.note.from).join(" "); st.note.last = performance.now();
    if (final) { if (st.note.text) command("note", st.note.text); hear.noteOpen = null; st.note = null; st.used = ws.length; }
    return;
  }
  let k = st.used, ran = false;
  while (k < ws.length) {
    const rest = ws.slice(k).join(" ") + " ";
    let c = CMDS.find(([w]) => rest.startsWith(w + " "));
    if (!c && MODE !== "full" && ws[k] === "no" && k === st.used && F.hover) c = ["no", "note"];   // Safari hears "note" as "no"
    if (c && k - st.used > 1) { st.talky = true; break; }   // a command word inside a sentence is just talk ("move over here later")
    if (c && !st.talky) {
      const n = c[0].split(" ").length;
      if (c[1] === "note") { st.note = { from: k + n, text: "", last: performance.now() }; hear.noteOpen = st; st.used = ws.length; return; }
      command(c[1]); ran = true; k += n; st.used = k; continue;
    }
    k++;
    if (k - st.used > 1) { st.talky = true; break; }
  }
  if (!ran) {                                 // pacing words only as a short phrase on their own
    const tail = ws.slice(-3).join(" ");
    const hit = WORDS.find(([w]) => (" " + tail + " ").includes(" " + w + " ") && (MODE === "full" || !["yes", "yeah", "got it", "ready", "next"].includes(w)));
    const timed = MODE !== "full" && S.step && S.step[3];
    if (hit && !timed && ws.length - st.used <= 4 && !st.paced) { st.paced = true; S.heard = hit[0]; S.heardT = performance.now(); signal(hit[1]); }
  }
}
hear.st = {};
setInterval(() => {                           // a pause ends a note even before Safari calls it final
  const st = hear.noteOpen;
  if (st && st.note && st.note.text && performance.now() - st.note.last > NOTE_PAUSE) { command("note", st.note.text); st.note = null; hear.noteOpen = null; }
}, 200);
function listen() {
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SR) { S.heard = "no voice here, use the buttons"; S.heardT = performance.now() + 4000; return; }
  const r = new SR(); r.continuous = true; r.interimResults = true; r.lang = "en-US";
  r.onresult = (e) => {
    for (let j = e.resultIndex; j < e.results.length; j++) {
      const words = e.results[j][0].transcript.toLowerCase().replace(/[^a-z ]/g, " ").replace(/\s+/g, " ").trim();
      hear(words, e.results[j].isFinal, (listen.gen || 0) + ":" + j);
    }
  };
  r.onend = () => { listen.gen = (listen.gen || 0) + 1; if (running || !REC.t0) setTimeout(() => { try { r.start(); } catch (_) {} }, 200); };
  r.onerror = () => {};
  try { r.start(); } catch (_) {}
}
window.__hear = hear;

// ---------------------------------------------------------------- finish and hand over the files
let files = [];
async function finish() {
  running = false; S.txt = ""; $("bar").hidden = true;
  if (REC.rec && REC.rec.state !== "inactive") { await new Promise((res) => { REC.rec.onstop = res; REC.rec.stop(); }); }
  stream && stream.getTracks().forEach((t) => t.stop());
  const sess = new Date().toISOString().replace(/[-:]/g, "").slice(0, 15).replace("T", "-") + (MODE === "sv" ? "-shapes-voice" : MODE === "final" ? "-stark-final" : "-phone-drill");
  const meta = { session: sess, source: "phone", ua: navigator.userAgent, reach: REACH, tune: TUNE, mime: REC.mime,
    screen: [W, H], sheet: [SX, SY], route: ROUTE, items: ITEMS.map(({ id, x, y, hit }) => ({ id, x, y, hit })),
    mode: MODE, lookback: LOOKBACK, steps: STEPS, video_w: $("video").videoWidth, video_h: $("video").videoHeight, orientation: screen.orientation?.type || "", fps: FPS.log, stalls: FPS.stalls };
  const bundle = JSON.stringify({ v: 1, meta, steps: REC.steps, frames: REC.frames, voice: REC.voice, speech: REC.speech });
  files = [new File([bundle], sess + ".json", { type: "application/json" })];
  if (REC.chunks.length) {
    const ext = REC.mime.includes("mp4") ? ".mp4" : ".webm";
    files.push(new File(REC.chunks, sess + ext, { type: REC.mime || "video/mp4" }));
  }
  $("end").hidden = false;
  $("links").innerHTML = "";
  for (const f of files) {
    const a = document.createElement("a"); a.href = URL.createObjectURL(f); a.download = f.name;
    a.textContent = `Save ${f.name.endsWith(".json") ? "hand points" : "video"} (${(f.size / 1e6).toFixed(1)} MB)`; $("links").appendChild(a);
  }
  window.__drillDone = { sess, sizes: files.map((f) => f.size), steps: REC.steps.length, frames: REC.frames.length };
}
$("share").onclick = async () => {
  try { if (navigator.canShare && navigator.canShare({ files })) await navigator.share({ files, title: "Hand training" }); else $("links").scrollIntoView(); }
  catch (_) {}
};
function pick(m) { MODE = m; STEPS = m === "sv" ? STEPS_SV : m === "final" ? STEPS_FINAL : STEPS_FULL; window.__drill.STEPS = STEPS; start(); }
$("go").onclick = () => pick("full");
$("go2").onclick = () => pick("sv");
$("go3").onclick = () => pick("final");
if (params.get("mode") === "sv") { MODE = "sv"; STEPS = STEPS_SV; }
window.__drill = { signal, S, cur, REC, handsFromResult, onHands, STEPS };
window.__drillF = F;
