// Offline cache. Online: always fetch the newest page and code first, and refresh the saved copy.
// Offline (or no answer in 4 s): use the saved copy. Big files (hand model, wasm, fonts) come from the saved copy first.
const V = "remote-20261219f";
const FILES = ["./", "index.html", "remote.webmanifest", "fonts/FunnelDisplay-300.ttf", "fonts/FunnelDisplay-500.ttf", "fonts/HostGrotesk-400.ttf", "fonts/HostGrotesk-500.ttf", "drill.html", "drill.js", "mp/vision_bundle.mjs", "mp/wasm/vision_wasm_internal.js",
  "mp/wasm/vision_wasm_internal.wasm", "mp/hand_landmarker.task", "fonts/FunnelDisplay-ExtraBold.ttf",
  "fonts/HostGrotesk-Regular.ttf", "fonts/SplineSansMono-Regular.ttf", "manifest.json", "icon.png", "stark.html", "stark.js", "stark/sand.jpg", "stark/close.jpg", "stark/area.jpg", "stark/logo.jpg"];
const BIG = /\/(mp|fonts|stark)\//;
self.addEventListener("install", (e) => { self.skipWaiting(); e.waitUntil(caches.open(V).then((c) => c.addAll(FILES))); });
self.addEventListener("activate", (e) => e.waitUntil((async () => {
  const ks = await caches.keys();
  await Promise.all(ks.filter((k) => k !== V).map((k) => caches.delete(k)));
  await self.clients.claim();
})()));
self.addEventListener("fetch", (e) => {
  const req = e.request; if (req.method !== "GET") return;
  const url = new URL(req.url); if (url.origin !== location.origin) return;
  if (BIG.test(url.pathname)) {
    e.respondWith(caches.match(req, { ignoreSearch: true }).then((r) => r || fetch(req)));
    return;
  }
  e.respondWith((async () => {
    const c = await caches.open(V);
    try {
      const r = await Promise.race([fetch(req, { cache: "no-cache" }), new Promise((_, no) => setTimeout(() => no(new Error("slow")), 4000))]);
      if (r && r.ok) c.put(url.pathname.endsWith("/") ? req : new Request(url.origin + url.pathname), r.clone());
      return r;
    } catch (_) {
      return (await c.match(req, { ignoreSearch: true })) || (url.pathname.includes("stark") ? await c.match("stark.html") : null) || (await c.match("index.html")) || Response.error();
    }
  })());
});
