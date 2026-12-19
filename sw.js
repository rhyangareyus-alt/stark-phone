// Offline cache: everything the drill needs lives on the phone after the first open.
const V = "drill-20261219a";
const FILES = ["./", "drill.html", "drill.js?v=20261218e", "drill.js", "mp/vision_bundle.mjs", "mp/wasm/vision_wasm_internal.js",
  "mp/wasm/vision_wasm_internal.wasm", "mp/hand_landmarker.task", "fonts/FunnelDisplay-ExtraBold.ttf",
  "fonts/HostGrotesk-Regular.ttf", "fonts/SplineSansMono-Regular.ttf", "manifest.json", "icon.png"];
self.addEventListener("install", e => { self.skipWaiting(); e.waitUntil(caches.open(V).then(c => c.addAll(FILES))); });
self.addEventListener("activate", e => e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== V).map(k => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener("fetch", e => {
  if (e.request.method !== "GET") return;
  e.respondWith(caches.match(e.request, { ignoreSearch: false }).then(r => r || caches.match(e.request, { ignoreSearch: true })).then(r => r || fetch(e.request)));
});
