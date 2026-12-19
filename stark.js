// Stark v1 (Dec 19). Phone only: cockpit line up, Garey hold, boards on the mirrored phone screen,
// point is the cursor, voice does the verbs. Nothing leaves the phone except the test files he chooses to send.
import { FilesetResolver, HandLandmarker } from "./mp/vision_bundle.mjs";
const BASE = new URL(".", import.meta.url).href;
const $ = (id) => document.getElementById(id);
const W = 1920, H = 1080, BGX = -210, BGW = 2340;       // world = 16:9 TV space, backdrops are 2340 wide to fill a phone
const params = new URLSearchParams(location.search);
const REACH = Number(params.get("reach") || localStorage.getItem("stage.reach") || 55);
const INK = "#0F3438", TEAL = "#127C86", CORAL = "#F2643D", SAND = "#EEE8DA", MUTED = "#4E6E6E";
const FD = "'Funnel Display', sans-serif", HG = "'Host Grotesk', sans-serif", MO = "'Spline Sans Mono', monospace";

// ---------------------------------------------------------------- commands: one table drives the voice parser and the cheat sheet
const COMMANDS = [
  { w: "next board", say: "next board", how: "Flip to the next board. From the logo it brings up board 1.", alias: ["next slide"] },
  { w: "last board", say: "last board", how: "Flip back one board. From board 1 it goes back to the logo.", alias: ["previous board", "go back a board"] },
  { w: "select", say: "select", how: "Point at a piece and say it. Each one gets a number.", alias: ["this one"] },
  { w: "clear", say: "clear", how: "Drop the selection.", alias: ["deselect"] },
  { w: "move", say: "move \u2026 here", how: "Point at a piece, say move. Point at the spot, say here.", alias: [] },
  { w: "here", say: "", how: "", alias: [] },
  { w: "delete", say: "delete", how: "Point at a piece. With nothing under your finger it deletes the selection.", alias: ["remove"] },
  { w: "undo", say: "undo", how: "Takes back the last change on this board.", alias: [] },
  { w: "add", say: "add \u2026", how: "Point, say add and the unit, then pause. \u201cadd third squad\u201d, \u201cadd enemy mortar team\u201d, \u201cadd scout platoon HQ\u201d. Plain add drops a squad.", alias: [] },
  { w: "combine", say: "merge", how: "Select two or more first. They join into one piece, one echelon up.", alias: ["combine"] },
  { w: "break out", say: "break out", how: "Point at a merged piece. Its pieces come back.", alias: ["break it out", "breakout", "break"] },
  { w: "tag", say: "tag \u2026", how: "Point at a piece, say tag and your words. The tag rides with the piece when it moves.", alias: ["label", "tack"] },
  { w: "note", say: "note \u2026", how: "Point anywhere, say note and your words. The card stays right where you pointed.", alias: ["no (while pointing at a piece)"] },
  { w: "draw", say: "draw \u2026 stop", how: "Say draw, trace with your finger, say stop. Dotted route.", alias: [] },
  { w: "stop", say: "", how: "", alias: [] },
  { w: "zoom in", say: "zoom in", how: "Zooms toward where you point.", alias: [] },
  { w: "zoom out", say: "zoom out", how: "One step back out.", alias: [] },
  { w: "reset view", say: "whole view", how: "Back to the full board.", alias: ["reset view"] },
  { w: "stark off", say: "Stark off", how: "Back to the logo. Then stop mirroring. Hold the logo to get back here.", alias: ["start off", "stock off", "star off", "stark of", "starck off"] },
];
const CMDS = [];
for (const c of COMMANDS) { CMDS.push([c.say && !c.say.includes("\u2026") ? c.say.toLowerCase() : c.w, c.w]); for (const a of c.alias) if (!a.includes("(")) CMDS.push([a, c.w]); }
if (!CMDS.some(([w]) => w === "merge")) CMDS.push(["merge", "combine"]);
CMDS.push(["note", "note"], ["here", "here"], ["stop", "stop"], ["whole view", "reset view"]);
CMDS.sort((a, b) => b[0].length - a[0].length);         // longest phrase wins ("break out" before "break")

// ---------------------------------------------------------------- board library (pre-staged on the phone)
const IMG = {};
for (const k of ["sand", "close", "area", "logo"]) { IMG[k] = new Image(); IMG[k].src = BASE + "stark/" + k + ".jpg"; }
const P = (id, name, x, y, ech, side = "f") => ({ id, name, x, y, ech, side });
const LIB = [
  { id: "concept", title: "Concept of the operation", kind: "slide" },
  { id: "raid", title: "Hill 441 raid", kind: "sand table", bg: "sand", pieces: [
    P("hq", "B CO HQ", 300, 960, "co"), P("p1", "1 PLT", 560, 860, "plt"), P("p2", "2 PLT", 790, 880, "plt"), P("p3", "3 PLT", 1030, 860, "plt"),
    P("wp", "WPNS", 1270, 870, "plt"), P("s1", "1 SQD", 420, 470, "sqd"), P("s2", "2 SQD", 600, 420, "sqd"), P("s3", "3 SQD", 520, 580, "sqd"),
    P("e1", "EN SQD", 880, 170, "sqd", "h"), P("e2", "EN SQD", 1110, 165, "sqd", "h"), P("e3", "EN OP", 1460, 400, "", "h")] },
  { id: "hawk", title: "OBJ Hawk close up", kind: "sand table", bg: "close", ps: 1.35, pieces: [
    P("a1", "1 SQD", 700, 720, "sqd"), P("a2", "2 SQD", 940, 760, "sqd"), P("a3", "3 SQD", 1180, 720, "sqd"), P("sb", "WPNS", 1560, 620, "plt"),
    P("h1", "EN SQD", 1290, 330, "sqd", "h"), P("h2", "EN OP", 620, 330, "", "h")] },
  { id: "timeline", title: "Rehearsal timeline", kind: "slide" },
  { id: "area", title: "Area overview", kind: "map", bg: "area", pieces: [] },
];
const lib = (id) => LIB.find((b) => b.id === id);
let LINEUP = (() => {
  try { const s = JSON.parse(localStorage.getItem("stark.lineup") || "null"); if (Array.isArray(s) && s.every((r) => lib(r.id))) {
    for (const b of LIB) if (!s.some((r) => r.id === b.id)) s.push({ id: b.id, on: false }); return s; } } catch (_) {}
  return [{ id: "concept", on: true }, { id: "raid", on: true }, { id: "hawk", on: true }, { id: "timeline", on: true }, { id: "area", on: false }];
})();
const saveLineup = () => localStorage.setItem("stark.lineup", JSON.stringify(LINEUP));

// ---------------------------------------------------------------- tracking pipeline (same as the drills, TUNE from his Dec 19 data)
const TUNE = { euro_mincut: 1.4, euro_beta: 6, euro_dcut: 1.0, pinch_on: 0.26, pinch_off: 0.32, curl_on: 0.85, curl_off: 0.95, debounce: 2, born_ms: 600 };
try { Object.assign(TUNE, JSON.parse(params.get("tune") || "{}")); } catch (_) {}
class OneEuro {
  constructor() { this.minCut = TUNE.euro_mincut; this.beta = TUNE.euro_beta; this.dCut = TUNE.euro_dcut; this.x = null; }
  alpha(cut, dt) { const r = 2 * Math.PI * cut * dt; return r / (r + 1); }
  f(x, t) {
    if (this.x === null) { this.x = x; this.dx = 0; this.t = t; return x; }
    const dt = Math.max(1e-3, (t - this.t) / 1000); this.t = t;
    const dx = (x - this.x) / dt; this.dx += this.alpha(this.dCut, dt) * (dx - this.dx);
    this.x += this.alpha(this.minCut + this.beta * Math.abs(this.dx), dt) * (x - this.x); return this.x;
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
function mapToTV(p) { const span = 0.75 - 0.4 * REACH / 100; return { x: (1 - p.x - (0.5 - span / 2)) / span, y: (p.y - (0.45 - span * 0.42)) / (span * 0.84) }; }
const tracks = {}, cur = {}, SH = {};
function shapeOf(lm, pose) {
  const ext = (tip, pip) => d2(lm[tip], lm[0]) > d2(lm[pip], lm[0]) * 1.12;
  const i = ext(8, 6), m = ext(12, 10), r = ext(16, 14), p = ext(20, 18);
  if (pose === "pinch") return "pinch"; if (pose === "fist" || pose === "rest") return "fist";
  if (i && m && r && p) return "open"; if (i && m && r && !p) return "three"; if (i && m && !r && !p) return "peace"; if (i && !m && !r && !p) return "point";
  return "other";
}
function shapeTrack(k, lm, pose, t) {
  const raw = shapeOf(lm, pose), sh = SH[k] || (SH[k] = { shape: raw, since: t, cand: null, n: 0 });
  if (raw === sh.shape) sh.cand = null; else if (raw === sh.cand) { if (++sh.n >= 3) { sh.shape = raw; sh.since = t; sh.cand = null; } } else { sh.cand = raw; sh.n = 1; }
}
function handsFromResult(res, t) {
  const out = [], lms = res.landmarks || [];
  for (let i = 0; i < Math.min(2, lms.length); i++) {
    const lm = lms[i];
    let k = (res.handednesses?.[i]?.[0]?.categoryName || "Right")[0];
    if (out.some((h) => h.k === k)) k = k === "R" ? "L" : "R";
    const tr = tracks[k] || (tracks[k] = { fx: new OneEuro(), fy: new OneEuro(), pose: "other", cand: null, candN: 0, anchorPose: null, off: { x: 0, y: 0 }, last: null });
    let pose = classify(lm, tr.pose); shapeTrack(k, lm, pose, t);
    if (tr.born === undefined) tr.born = t;
    if (pose === "pinch" && tr.pose !== "pinch" && t - tr.born < TUNE.born_ms) pose = "other";
    if (pose !== tr.pose) { if (tr.cand === pose) tr.candN++; else { tr.cand = pose; tr.candN = 1; }
      if (tr.candN >= TUNE.debounce || tr.pose === "pinch") { tr.pose = pose; tr.cand = null; } } else tr.cand = null;
    const a = anchor(lm, tr.pose);
    if (tr.anchorPose !== tr.pose && tr.last) { tr.off = { x: tr.last.x - a.x, y: tr.last.y - a.y }; tr.anchorPose = tr.pose; } else if (!tr.last) tr.anchorPose = tr.pose;
    tr.off.x *= 0.82; tr.off.y *= 0.82;
    const raw = { x: a.x + tr.off.x, y: a.y + tr.off.y }; tr.last = raw;
    const m = mapToTV(raw), x = tr.fx.f(m.x, t), y = tr.fy.f(m.y, t);
    let sent = tr.pose === "other" ? "open" : tr.pose;
    if (y > 1.04 && sent !== "pinch" && !(sent === "fist" && tr.held)) sent = "rest";
    tr.held = sent === "fist";
    out.push({ k, x: Math.max(0, Math.min(1, x)), y: Math.max(0, Math.min(1, y)), pose: sent });
  }
  for (const k of Object.keys(tracks)) if (!out.some((h) => h.k === k)) { delete tracks[k]; delete SH[k]; }
  for (const h of out) {
    let rx = h.x * W, ry = h.y * H; const c = cur[h.k];
    if (c && t - c.t < 350 && ry < H - 0.5) { const a = Math.min(1, 0.25 + Math.hypot(c.x - rx, c.y - ry) / 90); rx = c.x + a * (rx - c.x); ry = c.y + a * (ry - c.y); }
    cur[h.k] = { x: rx, y: ry, t, pose: ry >= H - 0.5 ? "rest" : h.pose };
  }
  for (const k of Object.keys(cur)) if (!out.some((h) => h.k === k)) delete cur[k];
  return out;
}

// ---------------------------------------------------------------- show state
const ST = { live: false, scene: "logo", show: [], B: {}, T: null, word: null, pill: [], railHot: null, speakT: 0, ended: false, loading: "" };
function freshBoard(id) {
  const b = lib(id);
  return { id, items: (b.pieces || []).map((p) => ({ ...p })), notes: [], routes: [], drawing: null, sel: [], undo: [], moving: null,
    view: { s: 1, cx: W / 2, cy: H / 2 }, hover: null, flash: {} };
}
const curB = () => (typeof ST.scene === "number" ? ST.B[ST.show[ST.scene]] : null);
const toB = (B, x, y) => [(x - W / 2) / B.view.s + B.view.cx, (y - H / 2) / B.view.s + B.view.cy];
const SIZE = { team: [70, 48], sqd: [76, 52], sec: [84, 56], plt: [92, 62], co: [92, 62], bn: [92, 62], "": [60, 50] };
function dims(p) { if (p.side === "h") return [60, 56]; const s = SIZE[p.ech] || SIZE.plt; return p.group ? [108, 70] : s; }
function pieceAt(B, x, y, near = 0) {
  if (!B) return null; const [bx, by] = toB(B, x, y), ps = lib(B.id).ps || 1; let best = null;
  for (const p of B.items) {
    if (p.gone) continue;
    const [w, h] = dims(p), hw = ((p.side === "h" ? h * 0.78 + 14 : w / 2 + 14) + 6) * ps, hh = ((p.side === "h" ? h * 0.78 + 14 : h / 2 + 14) + 6) * ps;
    const d = Math.hypot(bx - p.x, by - p.y);
    if ((Math.abs(bx - p.x) <= hw && Math.abs(by - p.y) <= hh + 12) || (near && d < near)) if (!best || d < best[0]) best = [d, p.id];
  }
  return best && best[1];
}
const itemOf = (B, id) => B && B.items.find((p) => p.id === id);

// ---------------------------------------------------------------- drawing
const cv = $("cv"), g = cv.getContext("2d");
let DPR = 1, sc = 1, ox = 0, oy = 0;
function fit() {
  DPR = Math.min(2, window.devicePixelRatio || 1);
  cv.width = Math.round(innerWidth * DPR); cv.height = Math.round(innerHeight * DPR);
  sc = Math.min(cv.width / W, cv.height / H); ox = (cv.width - W * sc) / 2; oy = (cv.height - H * sc) / 2;
  for (const k of ["a", "b"]) { SNAP[k].width = cv.width; SNAP[k].height = cv.height; }
}
const SNAP = { a: document.createElement("canvas"), b: document.createElement("canvas") };
addEventListener("resize", fit); fit();
function rr(c, x, y, w, h, r) { c.beginPath(); c.roundRect ? c.roundRect(x, y, w, h, r) : c.rect(x, y, w, h); }
function glass(c, x, y, w, h, r, shadow = true) {
  c.save();
  if (shadow) { c.shadowColor = "rgba(15,52,56,.32)"; c.shadowBlur = 26; c.shadowOffsetY = 12; }
  const gr = c.createLinearGradient(x, y, x + w * 0.6, y + h);
  gr.addColorStop(0, "rgba(255,255,255,.94)"); gr.addColorStop(0.55, "rgba(255,255,255,.66)"); gr.addColorStop(1, "rgba(228,241,240,.74)");
  rr(c, x, y, w, h, r); c.fillStyle = gr; c.fill(); c.restore();
  rr(c, x + 0.5, y + 0.5, w - 1, h - 1, r); c.strokeStyle = "rgba(15,52,56,.13)"; c.lineWidth = 1; c.stroke();
  c.beginPath(); c.moveTo(x + r, y + 1.5); c.lineTo(x + w - r, y + 1.5); c.strokeStyle = "rgba(255,255,255,.95)"; c.lineWidth = 2.5; c.stroke();
}
function chip(c, p, o = {}) {
  const [w, h] = dims(p), hostile = p.side === "h", col = hostile ? CORAL : TEAL, lift = o.lift ? 16 : 0;
  c.save(); c.translate(p.x, p.y); if (o.ghost) c.globalAlpha = 0.45;
  if (!o.ghost) { c.fillStyle = hostile ? "rgba(122,42,20,.16)" : "rgba(15,52,56,.16)"; c.beginPath(); c.ellipse(0, (hostile ? h * 0.78 : h / 2) + 20, w * 0.62, 10, 0, 0, 7); c.fill(); }
  c.translate(0, -lift);
  let top;
  if (!hostile) {
    glass(c, -w / 2 - 12, -h / 2 - 12, w + 24, h + 24, 18, !o.ghost);
    c.fillStyle = "rgba(18,124,134,.08)"; c.fillRect(-w / 2, -h / 2, w, h);
    c.strokeStyle = col; c.lineWidth = 4; c.strokeRect(-w / 2, -h / 2, w, h);
    entMark(c, p.ent || "inf", w, h, col);
    if (p.hq) { c.beginPath(); c.moveTo(-w / 2, h / 2); c.lineTo(-w / 2, h / 2 + 34); c.stroke(); }
    top = -h / 2 - 22;
  } else {
    const r = h * 0.78; glass(c, -r - 14, -r - 14, 2 * r + 28, 2 * r + 28, 20, !o.ghost);
    c.beginPath(); c.moveTo(0, -r); c.lineTo(r, 0); c.lineTo(0, r); c.lineTo(-r, 0); c.closePath(); c.fillStyle = "rgba(242,100,61,.1)"; c.fill();
    c.strokeStyle = col; c.lineWidth = 4; c.stroke();
    entMark(c, p.ent || "inf", r, r, col);
    top = -r - 26;
  }
  c.fillStyle = col;
  if (p.ech === "team") { c.lineWidth = 3; c.beginPath(); c.arc(0, top, 7, 0, 7); c.moveTo(-9, top + 9); c.lineTo(9, top - 9); c.stroke(); }
  if (p.ech === "sqd") { c.beginPath(); c.arc(0, top, 6, 0, 7); c.fill(); }
  if (p.ech === "sec") for (const d of [-9, 9]) { c.beginPath(); c.arc(d, top, 6, 0, 7); c.fill(); }
  if (p.ech === "plt") for (const d of [-18, 0, 18]) { c.beginPath(); c.arc(d, top, 6, 0, 7); c.fill(); }
  if (p.ech === "co") c.fillRect(-3, top - 10, 6, 20);
  if (p.ech === "bn") { c.fillRect(-9, top - 10, 6, 20); c.fillRect(3, top - 10, 6, 20); }
  if (o.hover) { rr(c, -w / 2 - 20, -h / 2 - 20, w + 40, h + 40, 24); if (hostile) rr(c, -h * 0.78 - 22, -h * 0.78 - 22, h * 1.56 + 44, h * 1.56 + 44, 24); c.strokeStyle = "rgba(242,100,61,.55)"; c.lineWidth = 3; c.stroke(); }
  if (o.sel) {
    const e = hostile ? h * 0.78 + 24 : 0, bw = hostile ? 2 * e : w + 48, bh = hostile ? 2 * e : h + 48;
    rr(c, -bw / 2, -bh / 2, bw, bh, 26); c.strokeStyle = CORAL; c.lineWidth = 5; c.stroke();
    c.fillStyle = CORAL; c.beginPath(); c.arc(bw / 2 - 2, -bh / 2 + 2, 20, 0, 7); c.fill();
    c.fillStyle = "#fff"; c.font = `20px ${MO}`; c.textAlign = "center"; c.fillText(String(o.sel), bw / 2 - 2, -bh / 2 + 9);
  }
  if (o.flash) { rr(c, -w / 2 - 26, -h / 2 - 26, w + 52, h + 52, 28); c.strokeStyle = `rgba(242,100,61,${o.flash})`; c.lineWidth = 8; c.stroke(); }
  c.restore();
  if (p.name && !o.ghost) {
    c.fillStyle = hostile ? "#B8411F" : INK; c.font = `20px ${MO}`; c.textAlign = "center";
    c.fillText(p.name, p.x, p.y + (hostile ? h * 0.78 + 48 : h / 2 + 46) - lift);
  }
  if (!o.ghost && p.tags && p.tags.length) drawTags(c, p, p.y + (hostile ? h * 0.78 + 58 : h / 2 + 56) - lift + (p.hq ? 8 : 0));
}
function entMark(c, e, w, h, col) {             // doctrinal entity inside the frame (2525 style)
  c.strokeStyle = col; c.fillStyle = col; c.lineWidth = 4; c.beginPath();
  const X = () => { c.moveTo(-w / 2, -h / 2); c.lineTo(w / 2, h / 2); c.moveTo(w / 2, -h / 2); c.lineTo(-w / 2, h / 2); };
  if (e === "inf") X();
  else if (e === "mech") { X(); c.stroke(); c.beginPath(); c.ellipse(0, 0, w * 0.32, h * 0.26, 0, 0, 7); }
  else if (e === "armor") c.ellipse(0, 0, w * 0.32, h * 0.26, 0, 0, 7);
  else if (e === "recon") { c.moveTo(-w / 2, h / 2); c.lineTo(w / 2, -h / 2); }
  else if (e === "mortar") { c.arc(0, h * 0.2, h * 0.11, 0, 7); c.moveTo(0, h * 0.09); c.lineTo(0, -h * 0.3); c.moveTo(-h * 0.12, -h * 0.17); c.lineTo(0, -h * 0.3); c.lineTo(h * 0.12, -h * 0.17); }
  else if (e === "arty") { c.stroke(); c.beginPath(); c.arc(0, 0, h * 0.13, 0, 7); c.fill(); return; }
  else if (e === "eng") { c.moveTo(-w * 0.26, h * 0.16); c.lineTo(-w * 0.26, -h * 0.12); c.lineTo(w * 0.26, -h * 0.12); c.lineTo(w * 0.26, h * 0.16); c.moveTo(0, -h * 0.12); c.lineTo(0, h * 0.16); }
  else if (e === "med") { c.moveTo(-h * 0.24, 0); c.lineTo(h * 0.24, 0); c.moveTo(0, -h * 0.24); c.lineTo(0, h * 0.24); }
  else if (e === "aa") { c.moveTo(-w / 2, h / 2); c.lineTo(0, -h / 2); c.lineTo(w / 2, h / 2); }
  else if (e === "sniper") { X(); c.stroke(); c.font = `bold ${Math.round(h * 0.34)}px ${MO}`; c.textAlign = "center"; c.fillStyle = "#fff"; c.fillRect(-h * 0.36, -h * 0.2, h * 0.72, h * 0.4); c.fillStyle = col; c.fillText("SN", 0, h * 0.12); return; }
  else X();
  c.stroke();
}
function drawTags(c, p, y0) {                     // tags ride with the piece, under its name
  let y = y0; c.font = `18px ${MO}`; c.textAlign = "center";
  for (const tg of p.tags || []) { const s = tg.length > 26 ? tg.slice(0, 25) + "\u2026" : tg, tw = c.measureText(s).width + 26;
    rr(c, p.x - tw / 2, y, tw, 30, 15); c.fillStyle = "rgba(242,100,61,.92)"; c.fill(); c.fillStyle = "#fff"; c.fillText(s.toUpperCase(), p.x, y + 21); y += 36; }
}
function drawSlide(c, id) {
  c.fillStyle = SAND; c.fillRect(BGX - 200, -10, BGW + 400, H + 20);
  c.strokeStyle = "rgba(126,150,140,.16)"; c.lineWidth = 1;
  for (let x = -480; x < 2400; x += 160) { c.beginPath(); c.moveTo(x, 0); c.lineTo(x, H); c.stroke(); }
  for (let y = 120; y < H; y += 160) { c.beginPath(); c.moveTo(-400, y); c.lineTo(2400, y); c.stroke(); }
  c.textAlign = "left"; c.fillStyle = INK; c.font = `800 84px ${FD}`;
  if (id === "concept") {
    c.fillText("Concept of the operation", 170, 200); c.fillStyle = MUTED; c.font = `24px ${MO}`; c.fillText("Hill 441 raid \u00b7 three phases", 174, 248);
    const ph = [["1", "Move", "Cross PL BLUE on route IRON", "1 and 2 PLT lead, WPNS follows"], ["2", "Seize", "Take OBJ HAWK, Hill 441", "WPNS supports by fire from the east"],
      ["3", "Consolidate", "Hold the hill past PL GOLD", "Report, then prepare for counterattack"]];
    ph.forEach(([n, t, a, b], i) => {
      const x = 170 + i * 540, y = 360; glass(c, x, y, 500, 520, 28);
      c.fillStyle = TEAL; c.font = `800 120px ${FD}`; c.fillText(n, x + 40, y + 150);
      c.fillStyle = INK; c.font = `800 54px ${FD}`; c.fillText(t, x + 40, y + 240);
      c.font = `30px ${HG}`; wrap(c, a, x + 40, y + 300, 420, 38); c.fillStyle = MUTED; c.font = `22px ${MO}`; wrap(c, b, x + 40, y + 400, 420, 30);
    });
  } else {
    c.fillText("Rehearsal timeline", 170, 200); c.fillStyle = MUTED; c.font = `24px ${MO}`; c.fillText("Hill 441 raid \u00b7 times are hours", 174, 248);
    c.strokeStyle = TEAL; c.lineWidth = 8; c.lineCap = "round"; c.beginPath(); c.moveTo(200, 700); c.lineTo(1740, 700); c.stroke(); c.lineCap = "butt";
    const ev = [["0500", "Rehearsal"], ["0600", "Line of departure"], ["0645", "Cross PL BLUE"], ["0730", "OBJ HAWK secured"], ["0800", "Consolidate"]];
    ev.forEach(([t, s], i) => {
      const x = 260 + i * 350; c.fillStyle = i === 3 ? CORAL : TEAL; c.beginPath(); c.arc(x, 700, 16, 0, 7); c.fill();
      glass(c, x - 120, 470, 240, 130, 22); c.fillStyle = INK; c.textAlign = "center"; c.font = `800 56px ${FD}`; c.fillText(t, x, 556);
      c.font = `28px ${HG}`; wrap(c, s, x, 784, 300, 36, "center"); c.textAlign = "left";
    });
  }
}
function wrap(c, s, x, y, mw, lh, al = "left") {
  c.textAlign = al; let line = "", yy = y;
  for (const w of s.split(" ")) { const t = line ? line + " " + w : w; if (c.measureText(t).width > mw && line) { c.fillText(line, x, yy); line = w; yy += lh; } else line = t; }
  if (line) c.fillText(line, x, yy); return yy;
}
function drawNote(c, n, off = 0) {
  c.font = `30px ${HG}`; let nl = 1, ln = "";
  for (const w of n.text.split(" ")) { const t = ln ? ln + " " + w : w; if (c.measureText(t).width > 414 && ln) { nl++; ln = w; } else ln = t; }
  const hh = 70 + Math.min(4, nl) * 38, below = n.y < 560, right = n.x < 1300, cx = right ? n.x + 90 : n.x - 90 - 470;
  const cy = below ? n.y + 90 + off : n.y - 90 - hh - off;
  c.strokeStyle = TEAL; c.lineWidth = 3; c.beginPath(); c.moveTo(n.x, n.y); c.lineTo(right ? cx + 30 : cx + 440, below ? cy + 4 : cy + hh - 4); c.stroke();
  c.fillStyle = TEAL; c.beginPath(); c.arc(n.x, n.y, 12, 0, 7); c.fill(); c.strokeStyle = "rgba(18,124,134,.5)"; c.beginPath(); c.arc(n.x, n.y, 22, 0, 7); c.stroke();
  c.font = `30px ${HG}`; const lines = []; let line = "";
  for (const w of n.text.split(" ")) { const t = line ? line + " " + w : w; if (c.measureText(t).width > 414 && line) { lines.push(line); line = w; } else line = t; }
  if (line) lines.push(line); const h = 70 + lines.slice(0, 4).length * 38;
  glass(c, cx, cy, 470, h, 24); c.fillStyle = TEAL; c.font = `18px ${MO}`; c.textAlign = "left"; c.fillText("label", cx + 28, cy + 36);
  c.fillStyle = INK; c.font = `30px ${HG}`; lines.slice(0, 4).forEach((l, i) => c.fillText(l, cx + 28, cy + 76 + i * 38)); return hh;
}
function drawRoute(c, pts) {
  if (pts.length < 2) return; c.strokeStyle = "rgba(255,255,255,.7)"; c.lineWidth = 12; c.lineCap = "round"; c.lineJoin = "round"; c.setLineDash([2, 16]);
  c.beginPath(); pts.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y))); c.stroke();
  c.strokeStyle = CORAL; c.lineWidth = 7; c.stroke(); c.setLineDash([]); c.lineCap = "butt";
}
function drawBoard(c, id, live) {
  const b = lib(id), B = ST.B[id] || freshBoard(id), t = performance.now();
  c.save(); c.translate(W / 2, H / 2); c.scale(B.view.s, B.view.s); c.translate(-B.view.cx, -B.view.cy);
  if (b.kind === "slide") drawSlide(c, id);
  else { c.fillStyle = SAND; c.fillRect(BGX - 400, -200, BGW + 800, H + 400); if (IMG[b.bg].complete) c.drawImage(IMG[b.bg], BGX, 0, BGW, H); }
  for (const r of B.routes) drawRoute(c, r);
  if (B.drawing) drawRoute(c, B.drawing);
  for (const p of B.items) {
    if (p.gone || (live && B.moving === p.id)) continue;
    const si = B.sel.indexOf(p.id), fl = B.flash[p.id] ? Math.max(0, 1 - (t - B.flash[p.id]) / 600) : 0;
    const ps = b.ps || 1; c.save(); c.translate(p.x, p.y); c.scale(ps, ps); c.translate(-p.x, -p.y);
    chip(c, p, { sel: si >= 0 ? si + 1 : 0, hover: live && B.hover === p.id && si < 0, flash: live ? fl : 0 }); c.restore();
  }
  if (live && B.moving) {                                  // lifted piece, dashed line to the cursor, ghost where it lands
    const p = itemOf(B, B.moving), cc = mainCursor();
    chip(c, p, { lift: true, sel: B.sel.indexOf(p.id) + 1 });
    if (cc) { const [bx, by] = toB(B, cc.x, cc.y);
      c.strokeStyle = CORAL; c.lineWidth = 4; c.setLineDash([10, 12]); c.beginPath(); c.moveTo(p.x, p.y - 40); c.lineTo(bx, by); c.stroke(); c.setLineDash([]);
      chip(c, { ...p, x: bx, y: by, name: "" }, { ghost: true }); }
  }
  const stack = []; for (const n of B.notes) { const near = stack.filter((m) => Math.hypot(m.x - n.x, m.y - n.y) < 80); const off = near.reduce((s, m) => s + m.h + 14, 0); stack.push({ x: n.x, y: n.y, h: drawNote(c, n, off) }); }
  c.restore();
  const n = ST.show.indexOf(id) + 1;
  if (b.kind !== "slide" && n && B.view.s === 1) {                           // title, top left
    c.fillStyle = INK; c.font = `800 52px ${FD}`; c.textAlign = "left"; c.fillText(b.title, 150, 104);
    c.fillStyle = MUTED; c.font = `20px ${MO}`; c.fillText(`${b.kind} \u00b7 board ${n} of ${ST.show.length}`, 152, 140);
  }
}
// rail: slim glass rod on the left. Icons are 24 unit paths.
const ICON = {
  pen: "M4 20l4-1 11-11-3-3L5 16z M14 6l3 3", undo: "M9 7H4V2 M4 7a9 9 0 1 1-1 6", whole: "M4 4h16v16H4z M4 9h3 M17 9h3 M4 15h3 M17 15h3",
  zoom: "M10 4a6 6 0 1 1 0 12a6 6 0 1 1 0-12 M7 10h6 M15 15l5 5", merge: "M5 4v4a4 4 0 0 0 4 4h6a4 4 0 0 1 4 4v4 M19 4v4a4 4 0 0 1-4 4",
  close: "M6 6l12 12 M18 6L6 18",
};
const PATHS = {}; for (const [k, d] of Object.entries(ICON)) PATHS[k] = new Path2D(d);
function railItems(B) {
  const it = [["pen", "Draw", "draw"], ["undo", "Undo", "undo"], ["whole", "Whole view", "reset view"], ["zoom", "Zoom out", "zoom out"]];
  if (B && B.sel.length >= 2) it.push(["merge", "Merge", "combine", true]);
  it.push(["-"], ["close", "Stark off", "stark off"]); return it;
}
function railLayout(B) {
  const items = railItems(B), out = []; let y = 208;
  for (const it of items) { if (it[0] === "-") { y += 18; continue; } out.push({ it, x: 78, y: y + 30 }); y += 74; }
  return { out, top: 190, bot: y + 4 };
}
function drawRail(c, B) {
  const L = railLayout(B), t = performance.now();
  glass(c, 34, L.top, 88, L.bot - L.top, 44);
  for (const { it, x, y } of L.out) {
    const hot = ST.railHot && ST.railHot.k === it[0] && t - ST.railHot.t < 1000;
    if (it[3]) { c.fillStyle = TEAL; c.beginPath(); c.arc(x, y, 30, 0, 7); c.fill(); }
    if (hot) { c.strokeStyle = CORAL; c.lineWidth = 4; c.beginPath(); c.arc(x, y, 32, 0, 7); c.stroke(); }
    c.save(); c.translate(x - 15, y - 15); c.scale(30 / 24, 30 / 24); c.strokeStyle = it[3] ? "#fff" : INK; c.lineWidth = 2; c.lineCap = "round"; c.lineJoin = "round"; c.stroke(PATHS[it[0]]); c.restore();
    if (hot || it[3]) { c.font = `18px ${MO}`; const tw = c.measureText(it[1]).width; rr(c, x + 44, y - 18, tw + 24, 36, 14); c.fillStyle = "#fff"; c.fill();
      c.strokeStyle = "rgba(15,52,56,.12)"; c.lineWidth = 1; c.stroke(); c.fillStyle = INK; c.textAlign = "left"; c.fillText(it[1], x + 56, y + 6); }
  }
}
function drawStatus(c, B) {
  const t = performance.now(), mode = !B ? "" : B.drawing ? "drawing" : B.moving ? "moving " + (itemOf(B, B.moving)?.name || "") : B.sel.length ? "select \u00b7 " + B.sel.length : "point";
  const hands = Object.values(cur).some((q) => q.pose !== "rest"), talking = t - ST.speakT < 700;
  c.font = `20px ${MO}`; const label = ST.loading || "listening", mw = c.measureText(mode).width, lw = c.measureText(label).width;
  const w = 24 + 30 + 16 + mw + 40 + 44 + 12 + lw + 26, x = W - 56 - w, y = 56;
  glass(c, x, y, w, 62, 30);
  c.save(); c.translate(x + 22, y + 14); c.strokeStyle = hands ? TEAL : "rgba(15,52,56,.35)"; c.lineWidth = 2; c.lineCap = "round"; c.lineJoin = "round";
  c.stroke(new Path2D("M11 18V4a2.5 2.5 0 0 1 5 0v12 M16 15a2.5 2.5 0 0 1 5 0v3 M21 17a2.5 2.5 0 0 1 5 0v6c0 6-4 10-10 10h-1c-5 0-8-3-10-7l-3-6a2.4 2.4 0 0 1 4-2.6L11 22")); c.restore();
  c.fillStyle = INK; c.textAlign = "left"; c.fillText(mode, x + 70, y + 39);
  c.fillStyle = "rgba(15,52,56,.3)"; c.fillText("|", x + 70 + mw + 14, y + 39);
  const bx = x + 70 + mw + 40; c.fillStyle = TEAL;
  [8, 18, 24, 12, 6].forEach((h0, i) => { const h = talking ? 6 + Math.abs(Math.sin(t / 90 + i * 1.3)) * 18 : h0 * 0.5 + 3; c.fillRect(bx + i * 9, y + 43 - h, 5, h); });
  c.fillStyle = INK; c.fillText(label, bx + 56, y + 39);
}
function drawCursor(c, x, y) {
  c.save(); c.translate(x, y);
  c.fillStyle = "rgba(242,100,61,.14)"; c.beginPath(); c.arc(0, 0, 34, 0, 7); c.fill();
  c.strokeStyle = CORAL; c.lineWidth = 4; c.beginPath(); c.arc(0, 0, 30, 0, 7); c.stroke(); c.lineCap = "round";
  for (let a = 0; a < 4; a++) { c.rotate(Math.PI / 2); c.beginPath(); c.moveTo(0, -40); c.lineTo(0, -50); c.stroke(); }
  c.fillStyle = CORAL; c.beginPath(); c.arc(0, 0, 7, 0, 7); c.fill(); c.restore();
}
function mainCursor() { const e = Object.entries(cur).filter(([, q]) => q.pose !== "rest"); if (!e.length) return null; return (e.find(([k]) => k === "R") || e[0])[1]; }
function drawChrome(c, B) {
  drawRail(c, B); drawStatus(c, B);
  const t = performance.now();
  for (const q of Object.values(cur)) if (q.pose !== "rest") drawCursor(c, q.x, q.y);
  if (ST.word) {                                           // spoken word: small tag by the cursor, 0.8 s then 0.2 s fade
    const a = t - ST.word.t, al = a < 800 ? 1 : Math.max(0, 1 - (a - 800) / 200);
    if (al > 0) { c.globalAlpha = al * 0.95; c.font = `800 50px ${FD}`; const tw = c.measureText(ST.word.s).width;
      const x = Math.min(W - tw - 60, ST.word.x + 52), y = Math.max(40, ST.word.y + 20);
      rr(c, x, y - 4, tw + 28, 66, 16); c.fillStyle = "rgba(255,255,255,.74)"; c.fill(); c.strokeStyle = "rgba(242,100,61,.25)"; c.lineWidth = 1; c.stroke();
      c.fillStyle = CORAL; c.textAlign = "left"; c.fillText(ST.word.s, x + 14, y + 46); c.globalAlpha = 1; }
  }
  const pill = ST.pill.filter((p) => t - p.t < 5000);
  if (pill.length) {                                       // bottom pill: words and time only
    const words = pill.map((p) => p.s).join("  \u00b7  "), secs = pill.length > 1 ? `  ${((pill[pill.length - 1].t - pill[0].t) / 1000).toFixed(1)} s` : "";
    c.font = `20px ${MO}`; const tw = c.measureText(words + secs).width + 70, x = W / 2 - tw / 2, y = H - 92;
    const al = Math.min(1, (5000 - (t - pill[pill.length - 1].t)) / 600); c.globalAlpha = al;
    glass(c, x, y, tw, 48, 24, false); c.fillStyle = CORAL; c.beginPath(); c.arc(x + 28, y + 24, 6, 0, 7); c.fill();
    c.fillStyle = INK; c.textAlign = "left"; c.fillText(words, x + 46, y + 31); c.fillStyle = MUTED; c.fillText(secs, x + 46 + c.measureText(words).width, y + 31); c.globalAlpha = 1;
  }
}
function drawCoach(c) {
  const G = ST.guide; if (!G || G.i >= GUIDE.length) return;
  const st = GUIDE[G.i], done = G.ok, txt = done ? (st.last ? st.t : "Nice. Say \u201cdone\u201d for the next step.") : st.t;
  let fz = 34; c.font = `${fz}px ${HG}`; while (fz > 24 && c.measureText(txt).width > 1300) { fz -= 2; c.font = `${fz}px ${HG}`; }
  const w = Math.min(1500, c.measureText(txt).width + 170), x = W / 2 - w / 2, y = H - 178;
  rr(c, x, y, w, 70, 22); c.fillStyle = done ? "rgba(18,124,134,.95)" : "rgba(11,29,32,.92)"; c.fill();
  c.fillStyle = "#FF8A66"; c.font = `22px ${MO}`; c.textAlign = "left"; c.fillText(`${G.i + 1}/${GUIDE.length}`, x + 26, y + 44);
  c.fillStyle = "#fff"; c.font = `${fz}px ${HG}`; c.fillText(txt, x + 130, y + 46);
}
function guideTick() {
  const G = ST.guide; if (!G || G.i >= GUIDE.length || ST.T) return;
  const st = GUIDE[G.i]; if (!G.ok && st.ok) { try { G.ok = !!st.ok(curB()); } catch (_) {} }
}
function guideStep(d) {
  const G = ST.guide; if (!G) return;
  REC.voice.push({ t: +now().toFixed(3), w: "guide", step: G.i + 1, ok: G.ok, how: d });
  G.i = Math.max(0, Math.min(GUIDE.length - 1, G.i + (d === "back" ? -1 : 1))); G.ok = false; G.flips = 0;
}
function drawScene(c, scene, live) {
  c.setTransform(1, 0, 0, 1, 0, 0); c.fillStyle = scene === "logo" ? "#202527" : SAND; c.fillRect(0, 0, cv.width, cv.height);
  c.setTransform(sc, 0, 0, sc, ox, oy);
  c.save(); c.beginPath(); c.rect(-ox / sc, -oy / sc, cv.width / sc, cv.height / sc); c.clip();
  if (scene === "logo") { if (IMG.logo.complete) c.drawImage(IMG.logo, BGX, 0, BGW, H); if (live) drawCoach(c); }
  else { const id = ST.show[scene]; drawBoard(c, id, live); if (live) { drawChrome(c, ST.B[id]); drawCoach(c); } else drawRail(c, ST.B[id]); }
  c.restore();
}
function snap(k, scene) { drawScene(SNAP[k].getContext("2d"), scene, false); return SNAP[k]; }
function draw() {
  const t = performance.now();
  if (ST.T) {
    const T = ST.T, el = (t - T.t0) / 1000;
    g.setTransform(1, 0, 0, 1, 0, 0); g.drawImage(T.from, 0, 0);
    const n = 12, sw = cv.width / n;
    for (let k = 0; k < n; k++) {
      const i = T.dir > 0 ? k : n - 1 - k, p = Math.max(0, Math.min(1, (el - k * T.stag) / T.slat));
      if (p <= 0) continue;
      const ww = sw * Math.sin(p * Math.PI / 2), x = T.dir > 0 ? i * sw : (i + 1) * sw - ww;
      g.drawImage(T.to, i * sw, 0, sw, cv.height, x, 0, ww + 0.5, cv.height);
      if (p < 1) { g.fillStyle = `rgba(0,0,0,${(1 - p) * 0.35})`; g.fillRect(x, 0, ww + 0.5, cv.height); }
    }
    if (el >= (n - 1) * T.stag + T.slat) { ST.T = null; ST.scene = T.scene; }
    return;
  }
  guideTick(); drawScene(g, ST.scene, true);
}
function go(scene, kind) {                                 // flip from the current scene to another
  if (ST.T) return false;
  const from = snap("a", ST.scene);
  if (typeof scene === "number" && !ST.B[ST.show[scene]]) ST.B[ST.show[scene]] = freshBoard(ST.show[scene]);
  const to = snap("b", scene);
  const takeover = ST.scene === "logo" || scene === "logo";
  ST.T = { from, to, scene, t0: performance.now(), dir: kind === "back" ? -1 : 1, slat: takeover ? 0.18 : 0.16, stag: takeover ? 0.025 : 0.017 };
  if (ST.guide) ST.guide.flips++;
  ST.scene = scene; REC.scenes.push([+now().toFixed(3), scene === "logo" ? "logo" : ST.show[scene]]);
  return true;
}

// ---------------------------------------------------------------- commands
const LOOKBACK = [700, 150];
function hovTrack(t) {
  const B = curB(), c = mainCursor(); if (!B || ST.T) return;
  B.hover = c ? pieceAt(B, c.x, c.y) : null;
  if (!c) return;
  if (B.drawing) { const [bx, by] = toB(B, c.x, c.y), l = B.drawing[B.drawing.length - 1];
    if (Math.hypot(bx - l[0], by - l[1]) > 14) B.drawing.push([l[0] + (bx - l[0]) * 0.6, l[1] + (by - l[1]) * 0.6]); }
  HOV.push([t, pieceAt(B, c.x, c.y, 40), c.x, c.y]); while (HOV.length && t - HOV[0][0] > 2500) HOV.shift();
}
const HOV = [];
function aimAt(t) {
  const B = curB(), c = mainCursor();
  const w = HOV.filter((h) => t - h[0] <= LOOKBACK[0] && t - h[0] >= LOOKBACK[1]), cnt = {};
  for (const h of w) if (h[1]) cnt[h[1]] = (cnt[h[1]] || 0) + 1;
  let id = Object.entries(cnt).sort((a, b) => b[1] - a[1])[0]?.[0] || null, how = "lookback";
  const rec = HOV.filter((h) => t - h[0] <= 400);            // finger still and on a piece: trust what it is on now (Dec 19 data)
  if (c && B && B.hover && rec.length > 3) { const xs = rec.map((h) => h[2]), ys = rec.map((h) => h[3]);
    if (Math.max(...xs) - Math.min(...xs) < 30 && Math.max(...ys) - Math.min(...ys) < 30) { id = B.hover; how = "still"; } }
  const pt = c || (w.length ? { x: w[w.length - 1][2], y: w[w.length - 1][3] } : null);
  return { id, x: pt ? pt.x : null, y: pt ? pt.y : null, now: B ? B.hover : null, how };
}
let gN = 0;
// spoken unit library: "add infantry third squad", "add enemy mortar team", "add bravo company HQ"
const ORD = { first: 1, "1st": 1, one: 1, won: 1, second: 2, "2nd": 2, two: 2, to: 2, too: 2, third: 3, "3rd": 3, three: 3, fourth: 4, "4th": 4, four: 4, for: 4,
  fifth: 5, "5th": 5, five: 5, sixth: 6, "6th": 6, six: 6 };
const LETTER = { alpha: "A", bravo: "B", charlie: "C", delta: "D", echo: "E", headquarters_co: "HHC" };
const ECH = [["fire team", "team"], ["team", "team"], ["squad", "sqd"], ["section", "sec"], ["platoon", "plt"], ["company", "co"], ["battalion", "bn"]];
const ENT = [["anti armor", "aa"], ["anti tank", "aa"], ["javelin", "aa"], ["field artillery", "arty"], ["artillery", "arty"], ["arty", "arty"], ["mortars", "mortar"], ["mortar", "mortar"],
  ["mechanized", "mech"], ["mech", "mech"], ["bradley", "mech"], ["armor", "armor"], ["tanks", "armor"], ["tank", "armor"], ["reconnaissance", "recon"], ["recon", "recon"],
  ["scouts", "recon"], ["scout", "recon"], ["cavalry", "recon"], ["engineers", "eng"], ["engineer", "eng"], ["sappers", "eng"], ["sapper", "eng"], ["snipers", "sniper"],
  ["sniper", "sniper"], ["medical", "med"], ["medics", "med"], ["medic", "med"], ["aid station", "med"], ["weapons", "wpns"], ["infantry", "inf"], ["rifle", "inf"], ["light", "inf"]];
const ENT_SHORT = { aa: "AT", arty: "FA", mortar: "MTR", mech: "MECH", armor: "TK", recon: "SCT", eng: "ENG", sniper: "SNPR", med: "MED", wpns: "WPNS", inf: "" };
const ECH_SHORT = { team: "TM", sqd: "SQD", sec: "SEC", plt: "PLT", co: "CO", bn: "BN" };
function parseUnit(text) {
  const t = " " + (text || "").toLowerCase().replace(/head quarters|h q\b|command post/g, "hq") + " ";
  const has = (w) => t.includes(" " + w + " ");
  const side = /( enemy | hostile | opfor | op for | bad guy)/.test(t) ? "h" : "f";
  let ech = null, ent = null, num = null, letter = null;
  for (const [w, e] of ECH) if (has(w) || has(w + "s")) { ech = e; break; }
  for (const [w, e] of ENT) if (has(w)) { ent = e; break; }
  for (const [w, n] of Object.entries(ORD)) if (has(w)) { num = n; break; }
  for (const [w, l] of Object.entries(LETTER)) if (has(w)) { letter = l; break; }
  const hq = has("hq");
  const known = ech || ent || num || letter || hq || side === "h";
  if (!ech) ech = hq ? "co" : "sqd";
  const e = ent || "inf";
  let name = [letter ? letter : num, ENT_SHORT[e], ECH_SHORT[ech]].filter(Boolean).join(" ");
  if (hq) name += " HQ"; if (side === "h") name = "EN " + name;
  return { known: !!known, side, ech, ent: e === "wpns" ? "inf" : e, hq, name: name.trim() };
}
const UP = { team: "sqd", sqd: "plt", sec: "plt", plt: "co", co: "bn", bn: "bn", "": "sqd" };
function say(s, x, y) { const c = mainCursor(); ST.word = { s, t: performance.now(), x: x ?? c?.x ?? W / 2, y: y ?? c?.y ?? H / 2 }; ST.pill.push({ s, t: performance.now() }); ST.pill = ST.pill.slice(-3); }
function command(w, text, aim) {
  const t = performance.now(), a = aim || aimAt(t), B = curB();
  const ev = { t: +now().toFixed(3), w, text: text || null, aim: a.id, aim_now: a.now, how: a.how, x: a.x && Math.round(a.x), y: a.y && Math.round(a.y), scene: ST.scene === "logo" ? "logo" : ST.show[ST.scene], did: null };
  REC.voice.push(ev);
  const shown = { combine: "merge", note: "label", "reset view": "whole view", "stark off": "Stark off" }[w] || w;
  const railK = { draw: "pen", undo: "undo", "reset view": "whole", "zoom out": "zoom", combine: "merge", "stark off": "close" }[w];
  if (railK) ST.railHot = { k: railK, t };
  if (w === "next board" || w === "last board" || w === "stark off") {
    ST.word = null;
    if (w === "stark off") { if (ST.scene !== "logo" && go("logo", "back")) { ev.did = "logo"; ST.ended = true; } return; }
    if (ST.scene === "logo") { if (w === "next board" && ST.show.length && go(0, "fwd")) ev.did = ST.show[0]; return; }
    const n = ST.scene + (w === "next board" ? 1 : -1);
    if (n >= ST.show.length || n < 0) { if (go("logo", n < 0 ? "back" : "fwd")) ev.did = "logo"; }
    else if (go(n, w === "next board" ? "fwd" : "back")) ev.did = ST.show[n];
    return;
  }
  if (!B || ST.T) return;
  if (!["note", "tag", "add"].includes(w)) say(shown, a.x, a.y);
  const [bx, by] = a.x != null ? toB(B, a.x, a.y) : [null, null];
  const P0 = (id) => itemOf(B, id);
  let did = null;
  if (w === "select") { if (a.id && !B.sel.includes(a.id)) { B.sel.push(a.id); B.flash[a.id] = t; did = a.id; } else if (a.id) did = a.id; }
  else if (w === "clear") { B.sel = []; B.moving = null; did = "clear"; }
  else if (w === "delete") { const ids = a.id ? [a.id] : B.sel.slice(); if (ids.length) { ids.forEach((i) => { P0(i).gone = true; }); B.sel = B.sel.filter((i) => !ids.includes(i)); B.undo.push(["del", ids]); did = ids.join(","); } }
  else if (w === "undo") { const u = B.undo.pop(); if (u) { undo(B, u); did = "undo " + u[0]; } }
  else if (w === "add") { if (a.x != null) { const u = parseUnit(text); const n = { id: "n" + ++gN, name: u.known ? u.name : "NEW", x: bx, y: by, ech: u.ech, ent: u.ent, hq: u.hq, side: u.side };
    B.items.push(n); B.undo.push(["add", n.id]); B.flash[n.id] = t; did = n.id; ev.unit = u; say("add " + n.name.toLowerCase(), a.x, a.y); } }
  else if (w === "tag") { const id = a.id || (B.sel.length === 1 ? B.sel[0] : null);
    if (id && text) { const p = P0(id); (p.tags = p.tags || []).push(text); B.undo.push(["tag", id]); B.flash[id] = t; did = id; say("tag", a.x, a.y); }
    else if (text && a.x != null) { B.notes.push({ x: bx, y: by, text }); B.undo.push(["note"]); did = "note-spot"; say("note", a.x, a.y); } }
  else if (w === "move") { const id = a.id || (B.sel.length === 1 ? B.sel[0] : null); if (id) { B.moving = id; did = id; } }
  else if (w === "here") { if (B.moving && a.x != null) { const p = P0(B.moving); B.undo.push(["move", p.id, p.x, p.y]); p.x = bx; p.y = by; B.flash[p.id] = t; did = p.id; B.moving = null; } }
  else if (w === "combine") {
    const ids = B.sel.filter((i) => !P0(i).gone);
    if (ids.length >= 2) {
      const ps = ids.map(P0), x = ps.reduce((s, p) => s + p.x, 0) / ps.length, y = ps.reduce((s, p) => s + p.y, 0) / ps.length;
      const side = ps.every((p) => p.side === "h") ? "h" : "f", ech = UP[ps[0].ech] || "plt";
      const gp = { id: "g" + ++gN, name: (side === "h" ? "EN " : "") + ech.toUpperCase() + " (" + ids.length + ")", x, y: y - 10, ech, side, group: true, members: ids };
      ps.forEach((p) => (p.gone = true)); B.items.push(gp); B.sel = []; B.undo.push(["merge", gp.id]); B.flash[gp.id] = t; did = gp.id;
    }
  }
  else if (w === "break out") {
    let id = a.id && P0(a.id)?.group ? a.id : B.sel.find((i) => P0(i)?.group) || null;
    if (!id && !a.id) { const gs = B.items.filter((p) => p.group && !p.gone); if (gs.length === 1) id = gs[0].id; }
    if (id) { const gp = P0(id); gp.gone = true; gp.members.forEach((i) => { P0(i).gone = false; B.flash[i] = t; }); B.sel = B.sel.filter((i) => i !== id); B.undo.push(["break", id]); did = id; }
  }
  else if (w === "note") { if (a.x != null && text) { B.notes.push({ x: bx, y: by, text }); B.undo.push(["note"]); did = "spot"; say("note", a.x, a.y); } }
  else if (w === "draw") { if (a.x != null) { B.drawing = [[bx, by]]; did = "start"; } }
  else if (w === "stop") { if (B.drawing) { if (B.drawing.length > 1) { B.routes.push(B.drawing); B.undo.push(["route"]); } ev.route_pts = B.drawing.length; B.drawing = null; did = "stop"; } }
  else if (w === "zoom in") { if (a.x != null) { B.view = { s: Math.min(4, B.view.s * 1.8), cx: bx, cy: by }; did = "x" + B.view.s.toFixed(1); } }
  else if (w === "zoom out") { const s = Math.max(1, B.view.s / 1.8); B.view = s <= 1.01 ? { s: 1, cx: W / 2, cy: H / 2 } : { ...B.view, s }; did = "x" + s.toFixed(1); }
  else if (w === "reset view") { B.view = { s: 1, cx: W / 2, cy: H / 2 }; did = "whole"; }
  ev.did = did;
}
function undo(B, u) {
  const P0 = (id) => itemOf(B, id);
  if (u[0] === "del") u[1].forEach((i) => (P0(i).gone = false));
  else if (u[0] === "add") P0(u[1]).gone = true;
  else if (u[0] === "move") { const p = P0(u[1]); p.x = u[2]; p.y = u[3]; }
  else if (u[0] === "merge") { const gp = P0(u[1]); gp.gone = true; gp.members.forEach((i) => (P0(i).gone = false)); }
  else if (u[0] === "break") { const gp = P0(u[1]); gp.gone = false; gp.members.forEach((i) => (P0(i).gone = true)); }
  else if (u[0] === "note") B.notes.pop();
  else if (u[0] === "tag") P0(u[1]).tags.pop();
  else if (u[0] === "route") B.routes.pop();
}

// ---------------------------------------------------------------- voice (phone mic). Commands only count as short phrases, never inside a sentence.
const NOTE_PAUSE = 1400;
function hear(words, final, j) {
  REC.speech.push([+now().toFixed(3), j, final ? 1 : 0, words]); ST.speakT = performance.now();
  const ws = words.split(/\s+/).filter(Boolean), st = hear.st[j] || (hear.st[j] = { used: 0, note: null });
  if (st.note) { st.note.text = ws.slice(st.note.from).join(" "); st.note.last = performance.now();
    if (final) { capDone(st); st.used = ws.length; } return; }
  let k = st.used;
  if (ST.guide && !st.paced) {                          // guided test: "done" / "next step" / "skip" / "back", said on their own
    const tail = ws.slice(k).join(" "), P = { done: "next", "next step": "next", skip: "next", "skip it": "next", back: "back", "step back": "back" }[tail];
    if (P) { st.paced = true; st.used = ws.length; say(tail); guideStep(P); return; }
  }
  while (k < ws.length) {
    const rest = ws.slice(k).join(" ") + " ";
    let c = CMDS.find(([w]) => rest.startsWith(w + " "));
    const B = curB();
    if (!c && ws[k] === "no" && k === st.used && B && B.hover) c = ["no", "note"];      // Safari hears "note" as "no"
    if (c && k - st.used > 1) { st.talky = true; break; }
    if (c && !st.talky) {
      const n = c[0].split(" ").length;
      if (CAPTURE.has(c[1])) { st.note = { w: c[1], from: k + n, text: ws.slice(k + n).join(" "), last: performance.now(), aim: aimAt(performance.now()) }; hear.noteOpen = st; st.used = ws.length;
        say(c[1] === "note" && c[0] === "no" ? "note" : c[1]); if (final) capDone(st); return; }
      command(c[1]); k += n; st.used = k; continue;
    }
    k++; if (k - st.used > 1) { st.talky = true; break; }
  }
}
hear.st = {};
const CAPTURE = new Set(["note", "tag", "add"]);
function capDone(st) { const n = st.note; st.note = null; if (hear.noteOpen === st) hear.noteOpen = null; if (n && (n.text || n.w === "add")) command(n.w, n.text, n.aim); }
setInterval(() => { const st = hear.noteOpen; if (st && st.note && (st.note.text || st.note.w === "add") && performance.now() - st.note.last > NOTE_PAUSE) capDone(st); }, 200);
let SR = null;
function listen() {
  const C = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!C) { CHK.mic = "no voice in this browser"; return; }
  const r = new C(); r.continuous = true; r.interimResults = true; r.lang = "en-US"; SR = r;
  r.onresult = (e) => { for (let j = e.resultIndex; j < e.results.length; j++) {
    const words = e.results[j][0].transcript.toLowerCase().replace(/[^a-z ]/g, " ").replace(/\s+/g, " ").trim();
    hear(words, e.results[j].isFinal, (listen.gen || 0) + ":" + j); } };
  r.onstart = () => { CHK.mic = "ok"; };
  r.onend = () => { listen.gen = (listen.gen || 0) + 1; if (ST.live) setTimeout(() => { try { r.start(); } catch (_) {} }, 200); };
  r.onerror = (e) => { if (e.error === "not-allowed") CHK.mic = "mic blocked"; };
  try { r.start(); } catch (_) {}
}
window.__hear = hear;

// ---------------------------------------------------------------- camera, tracking, recording
const REC = { t0: 0, frames: [], voice: [], speech: [], scenes: [], chunks: [], mime: "", rec: null };
const now = () => (performance.now() - REC.t0) / 1000;
const FPS = { n: 0, t0: performance.now(), last: 0, fps: 0, stalls: 0, log: [] };
const CHK = { camera: "", mic: "" };
let stream = null, lmk = null;
async function startTracking() {
  ST.loading = "camera";
  try { stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "user", width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 30 } }, audio: false }); }
  catch (e) { CHK.camera = "camera blocked"; ST.loading = "no camera"; return; }
  const v = $("video"); v.srcObject = stream; await v.play();
  ST.loading = "loading hands";
  const files = await FilesetResolver.forVisionTasks(BASE + "mp/wasm");
  const opts = (delegate) => ({ baseOptions: { modelAssetPath: BASE + "mp/hand_landmarker.task", delegate }, runningMode: "VIDEO", numHands: 2,
    minHandDetectionConfidence: 0.6, minHandPresenceConfidence: 0.5, minTrackingConfidence: 0.5 });
  try { lmk = await HandLandmarker.createFromOptions(files, opts("GPU")); } catch (_) { lmk = await HandLandmarker.createFromOptions(files, opts("CPU")); }
  CHK.camera = "ok"; ST.loading = "";
  const mime = ["video/mp4", "video/webm;codecs=vp8", "video/webm"].find((m) => window.MediaRecorder && MediaRecorder.isTypeSupported(m)) || "";
  try { REC.rec = new MediaRecorder(stream, mime ? { mimeType: mime, videoBitsPerSecond: 1000000 } : {}); REC.mime = REC.rec.mimeType || mime;
    REC.rec.ondataavailable = (e) => e.data && e.data.size && REC.chunks.push(e.data); REC.rec.start(2000); REC.vt0 = v.currentTime; } catch (_) { REC.rec = null; }
}
function loop() {
  if (!ST.live) return;
  const v = $("video"), t = performance.now();
  if (window.__feedRes || (lmk && v.readyState >= 2 && v.currentTime !== loop.lastV)) {
    loop.lastV = v.currentTime;
    const res = window.__feedRes ? window.__feedRes(t) : lmk.detectForVideo(v, t);
    if (res) {
      const hands = handsFromResult(res, t);
      REC.frames.push({ t: +now().toFixed(4), vt: +(v.currentTime - (REC.vt0 || 0)).toFixed(3),
        lm: (res.landmarks || []).map((l) => l.map((p) => [+p.x.toFixed(4), +p.y.toFixed(4), +p.z.toFixed(4)])),
        hd: (res.handednesses || []).map((h) => [h?.[0]?.categoryName || "", +(h?.[0]?.score || 0).toFixed(3)]),
        in: hands.map(({ k, x, y, pose }) => ({ k, x: +x.toFixed(4), y: +y.toFixed(4), pose, sh: SH[k] ? SH[k].shape : null })) });
      hovTrack(t);
      FPS.n++; if (FPS.last && t - FPS.last > 250) FPS.stalls++; FPS.last = t;
      if (t - FPS.t0 > 1000) { FPS.fps = Math.round(FPS.n * 1000 / (t - FPS.t0)); FPS.log.push([+now().toFixed(1), FPS.fps, FPS.stalls]); FPS.n = 0; FPS.t0 = t; }
    }
  }
  draw();
  if (v.requestVideoFrameCallback && lmk && !window.__feedRes) v.requestVideoFrameCallback(loop); else requestAnimationFrame(loop);
}

// ---------------------------------------------------------------- cockpit
function thumb(id) {
  const c = document.createElement("canvas"); c.width = 288; c.height = 162; const x = c.getContext("2d");
  const s = 288 / W; x.setTransform(s, 0, 0, s, 0, 0); const keep = ST.B[id]; delete ST.B[id]; drawBoard(x, id, false); if (keep) ST.B[id] = keep; return c;
}
function renderList() {
  const L = $("list"); L.innerHTML = ""; let n = 0;
  LINEUP.forEach((r, i) => {
    const b = lib(r.id), row = document.createElement("div"); row.className = "row" + (r.on ? "" : " out"); row.dataset.i = i;
    const num = document.createElement("div"); num.className = "num"; num.textContent = r.on ? ++n : "";
    num.onclick = () => { r.on = !r.on; saveLineup(); renderList(); };
    const th = document.createElement("div"); th.className = "thumb"; th.appendChild(thumb(r.id));
    const tx = document.createElement("div"); tx.className = "txt"; tx.innerHTML = `<b></b><i></i>`; tx.querySelector("b").textContent = b.title; tx.querySelector("i").textContent = b.kind;
    tx.onclick = num.onclick;
    const gr = document.createElement("div"); gr.className = "grip"; gr.textContent = "\u2261"; dragable(gr, row, i);
    row.append(num, th, tx, gr); L.appendChild(row);
  });
  $("count").textContent = `${n} board${n === 1 ? "" : "s"} in the show \u00b7 drag to reorder`;
  $("ready").disabled = !n;
}
function dragable(handle, row, i) {
  handle.addEventListener("pointerdown", (e) => {
    e.preventDefault(); handle.setPointerCapture(e.pointerId);
    const rows = [...$("list").children], h = row.getBoundingClientRect().height + 7, y0 = e.clientY; let to = i;
    row.classList.add("drag");
    const mv = (ev) => { const dy = ev.clientY - y0; row.style.transform = `translateY(${dy}px)`; to = Math.max(0, Math.min(rows.length - 1, i + Math.round(dy / h)));
      rows.forEach((r, j) => { if (r === row) return; r.style.transform = j > i && j <= to ? `translateY(${-h}px)` : j < i && j >= to ? `translateY(${h}px)` : ""; }); };
    const up = () => { handle.removeEventListener("pointermove", mv); handle.removeEventListener("pointerup", up); handle.removeEventListener("pointercancel", up);
      const [r] = LINEUP.splice(i, 1); LINEUP.splice(to, 0, r); saveLineup(); renderList(); };
    handle.addEventListener("pointermove", mv); handle.addEventListener("pointerup", up); handle.addEventListener("pointercancel", up);
  });
}
function chips() {
  const C = $("chips"); C.innerHTML = "";
  const list = [["Camera", CHK.camera || "asks on Ready"], ["Mic", CHK.mic || "asks on Ready"], ["Offline copy", "serviceWorker" in navigator && navigator.serviceWorker.controller ? "ok" : "first open"]];
  for (const [n, s] of list) { const d = document.createElement("span"); d.className = "chip" + (s === "ok" ? "" : / blocked|no /.test(s) ? " no" : ""); d.textContent = s === "ok" ? "\u2713 " + n : n + ": " + s; C.appendChild(d); }
}
function sheet(which) {
  const B = $("sheetBody"); B.innerHTML = ""; $("sheetT").textContent = which === "cmd" ? "Commands" : "Test steps";
  if (which === "cmd") {
    for (const c of COMMANDS) if (c.say) { const d = document.createElement("div"); d.className = "cmd";
      const also = [...c.alias, ...(c.w === "combine" ? [] : [])].filter((a) => a !== c.say.toLowerCase());
      d.innerHTML = "<b></b><p></p><i></i>"; d.querySelector("b").textContent = c.say; d.querySelector("p").textContent = c.how;
      d.querySelector("i").textContent = also.length ? "also hears: " + also.join(", ") : ""; B.appendChild(d); }
    const d = document.createElement("div"); d.className = "cmd"; d.innerHTML = "<b>Point first</b><p>Your index finger is the cursor. Commands land on what you point at. Say them short and on their own. A command word inside a sentence is just talk.</p>"; B.prepend(d);
  } else {
    TEST.forEach((s, i) => { const d = document.createElement("div"); d.className = "step"; d.innerHTML = `<b>${i + 1}</b>`; d.append(s); B.appendChild(d); });
  }
  $("sheet").hidden = false;
}
// guided test: one step at a time on the stage. A check turns the line teal, "done" always moves on, "back" goes back.
const Q = (B, id) => B && B.items.find((p) => p.id === id);
const GUIDE = [
  { t: "Say \u201cnext board\u201d. The first board flips in over the logo.", ok: () => ST.scene !== "logo" },
  { t: "Say \u201cnext board\u201d until Hill 441 raid is up.", ok: (B) => B && B.id === "raid" },
  { t: "Point at 1 SQD, say \u201cselect\u201d. Then 2 SQD and 3 SQD the same way.", ok: (B) => B && ["s1", "s2", "s3"].every((i) => B.sel.includes(i)) },
  { t: "Say \u201cmerge\u201d. The three squads become one platoon.", ok: (B) => B && B.items.some((p) => p.group && !p.gone) },
  { t: "Point at the merged piece, say \u201cbreak out\u201d.", ok: (B) => B && !Q(B, "s1").gone && !B.items.some((p) => p.group && !p.gone) },
  { t: "Point at 2 PLT, say \u201cmove\u201d. Point near OBJ HAWK, say \u201chere\u201d.", ok: (B) => B && Math.hypot(Q(B, "p2").x - 790, Q(B, "p2").y - 880) > 100 },
  { t: "Point at EN OP, say \u201cdelete\u201d.", ok: (B) => B && Q(B, "e3").gone },
  { t: "Say \u201cundo\u201d. EN OP comes back.", ok: (B) => B && !Q(B, "e3").gone },
  { t: "Point at an empty spot, say \u201cadd infantry third squad\u201d, then pause.", ok: (B) => B && B.items.some((p) => p.id[0] === "n" && !p.gone && p.name === "3 SQD") },
  { t: "Point somewhere else, say \u201cadd enemy mortar team\u201d.", ok: (B) => B && B.items.some((p) => p.id[0] === "n" && !p.gone && p.side === "h") },
  { t: "Your turn: \u201cadd scout platoon\u201d, \u201cadd bravo company HQ\u201d, \u201cadd engineer squad\u201d. Say done when ready.", ok: (B) => B && B.items.filter((p) => p.id[0] === "n" && !p.gone).length >= 3 },
  { t: "Point at 1 PLT, say \u201ctag main effort\u201d. The tag sits under it.", ok: (B) => B && (Q(B, "p1").tags || []).length > 0 },
  { t: "Point at 1 PLT, say \u201cmove\u201d. Point somewhere else, say \u201chere\u201d. The tag rides along.", ok: (B) => B && (Q(B, "p1").tags || []).length > 0 && Math.hypot(Q(B, "p1").x - 560, Q(B, "p1").y - 860) > 100 },
  { t: "Point at an empty spot, say \u201cnote\u201d and a short sentence, then pause. The card stays put.", ok: (B) => B && B.notes.length > 0 },
  { t: "Point at the start of route IRON, say \u201cdraw\u201d, trace up to the objective, say \u201cstop\u201d.", ok: (B) => B && B.routes.length > 0 },
  { t: "Point at OBJ HAWK, say \u201czoom in\u201d.", ok: (B) => B && B.view.s > 1 },
  { t: "Say \u201czoom out\u201d. Then try \u201czoom in\u201d and \u201cwhole view\u201d.", ok: (B) => B && B.view.s === 1 },
  { t: "Say \u201cundo\u201d a few times and watch the board step back. Say done when ready.", ok: null },
  { t: "Say \u201cnext board\u201d, then \u201clast board\u201d.", ok: () => ST.guide.flips >= 2 },
  { t: "Free brief: talk the raid through with any commands. Plain talk should change nothing. Say done when finished.", ok: null },
  { t: "Say \u201cStark off\u201d. Then stop mirroring and hold the logo for 1 second.", ok: null, last: true },
];
const TEST = GUIDE.map((g) => g.t);
$("tBack").onclick = () => { location.href = "index.html#p4"; }; $("tCmd").onclick = () => sheet("cmd"); $("tTest").onclick = () => sheet("test"); $("sheetX").onclick = () => ($("sheet").hidden = true);

// ---------------------------------------------------------------- Ready, touch, end
async function ready(guided) {
  if (ST.live) return;
  ST.guide = guided === true ? { i: 0, ok: false, flips: 0 } : null;
  ST.show = LINEUP.filter((r) => r.on).map((r) => r.id); if (!ST.show.length) return;
  ST.B = {}; for (const id of ST.show) ST.B[id] = freshBoard(id);
  ST.scene = "logo"; ST.T = null; ST.ended = false; ST.pill = []; ST.word = null;
  REC.frames = []; REC.voice = []; REC.speech = []; REC.scenes = [[0, "logo"]]; REC.chunks = []; REC.t0 = performance.now();
  ST.live = true; window.__starkLive = true; $("pit").hidden = true; $("files").style.display = "none";
  listen();                                                // speech must start inside the tap (iOS)
  try { await navigator.wakeLock?.request("screen"); } catch (_) {}
  loop();
  if (!window.__feedRes) startTracking(); else { CHK.camera = "ok"; }
}
$("ready").onclick = () => ready(false); $("guide").onclick = () => ready(true);
let files = [];
async function endShow() {
  ST.live = false; window.__starkLive = false;
  try { SR && SR.abort(); } catch (_) {}
  if (REC.rec && REC.rec.state !== "inactive") await new Promise((res) => { REC.rec.onstop = res; REC.rec.stop(); });
  stream && stream.getTracks().forEach((t) => t.stop()); stream = null; lmk = null;
  const sess = new Date().toISOString().replace(/[-:]/g, "").slice(0, 15).replace("T", "-") + "-stark-v1";
  const boards = Object.fromEntries(Object.entries(ST.B).map(([id, B]) => [id, { items: B.items, notes: B.notes, routes: B.routes.map((r) => r.map(([x, y]) => [Math.round(x), Math.round(y)])), view: B.view }]));
  const meta = { session: sess, source: "phone", ua: navigator.userAgent, reach: REACH, tune: TUNE, mime: REC.mime, screen: [W, H], mode: "stark-v1", lookback: LOOKBACK,
    show: ST.show, video_w: $("video").videoWidth, video_h: $("video").videoHeight, fps: FPS.log, stalls: FPS.stalls, canvas: [cv.width, cv.height, DPR] };
  const bundle = JSON.stringify({ v: 1, meta, boards, scenes: REC.scenes, voice: REC.voice, speech: REC.speech, frames: REC.frames });
  files = [new File([bundle], sess + ".json", { type: "application/json" })];
  if (REC.chunks.length) files.push(new File(REC.chunks, sess + (REC.mime.includes("mp4") ? ".mp4" : ".webm"), { type: REC.mime || "video/mp4" }));
  window.__starkDone = { sess, sizes: files.map((f) => f.size), voice: REC.voice.length, frames: REC.frames.length };
  $("pit").hidden = false; $("files").style.display = "block"; chips(); renderList();
}
$("files").onclick = async () => {
  try { if (navigator.canShare && navigator.canShare({ files })) await navigator.share({ files, title: "Stark test" });
    else for (const f of files) { const a = document.createElement("a"); a.href = URL.createObjectURL(f); a.download = f.name; a.click(); } } catch (_) {}
};
// touch on the stage: swipe left or right flips boards, hold the logo 1 s to go back to Line up, tap the rail
let tch = null;
cv.addEventListener("pointerdown", (e) => { if (!ST.live) return; tch = { x: e.clientX, y: e.clientY, t: performance.now(), id: setTimeout(() => {
  if (ST.scene === "logo" && !ST.T) { tch = null; endShow(); } }, 1000) }; });
cv.addEventListener("pointerup", (e) => {
  if (!tch) return; clearTimeout(tch.id); const dx = e.clientX - tch.x, dy = e.clientY - tch.y, t0 = tch.t; tch = null;
  if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.5 && performance.now() - t0 < 700) { command(dx < 0 ? "next board" : "last board"); return; }
  if (typeof ST.scene !== "number" || ST.T) return;
  const wx = (e.clientX * DPR - ox) / sc, wy = (e.clientY * DPR - oy) / sc, B = curB();
  for (const { it, x, y } of railLayout(B).out) if (Math.hypot(wx - x, wy - y) < 40) { if (it[2] !== "draw") command(it[2]); return; }
});
cv.addEventListener("pointercancel", () => { if (tch) clearTimeout(tch.id); tch = null; });

// idle draw for the cockpit background (nothing heavy) and first paint
Promise.all([document.fonts.load(`800 40px ${FD}`), document.fonts.load(`20px ${MO}`), document.fonts.load(`20px ${HG}`),
  ...Object.values(IMG).map((i) => (i.complete ? 1 : new Promise((r) => { i.onload = i.onerror = r; })))]).then(() => { renderList(); chips(); });
renderList(); chips();
window.__stark = { ST, cur, REC, command, hear, ready, endShow, LINEUP, CHK, go, aimAt, renderList, get files() { return files; } };
