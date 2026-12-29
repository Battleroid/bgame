// Programs that must not compile, each next to its twin that must.
//
//     node pkg/bgame/src/contract/refused/check.mjs [path to blood.exe]
//
// Every case is a function in a package outside of bgame, where a game or a backend stands. `good`
// compiles. `bad` is the same with one mistake, and has to be refused with the error named in `why`: so a
// case can't pass because of a typo. It works in a temporary folder.
import { execFile } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const contract = join(dirname(fileURLToPath(import.meta.url)), "../../..");
const top = readFileSync(join(contract, "../../workspace.blood"), "utf8");
const toolchain = top.match(/toolchain: "([^"]*)"/);
const blood = process.argv[2] ?? process.env.BLOOD ?? join(homedir(), `.local/blood-${toolchain[1]}`, process.platform === "win32" ? "bin/blood.exe" : "blood");

const row = "needs { bgame.Gpu } fails { bgame.GpuError }";
const make = "bgame.Gpu.create_buffer(bgame.BufferDesc { size: 16, usage: bgame.BufferUsage.from_bits(bgame.BUF_COPY_DST) })?";
const mesh = "bgame.Gpu.create_ray_mesh(bgame.RayMeshDesc { corners: 3, triangles: 1 })?";
const scene = "bgame.Gpu.create_ray_scene(bgame.RaySceneDesc { instances: 1 })?";
const pass = "bgame.Gpu.begin_encoder().begin_compute(bgame.ComputePassDesc {})";

const cases = [
    { name: "a buffer that is never destroyed", why: "linear_not_consumed",
      good: `pub fn f() ${row} { let b = ${make}; bgame.Gpu.destroy_buffer(move b) }`,
      bad: `pub fn f() ${row} { let b = ${make} }` },
    { name: "a buffer that leaks when something after it fails", why: "linear_not_consumed",
      good: `pub fn f() ${row} { let b = ${make}; defer bgame.Gpu.destroy_buffer(move b); bgame.Gpu.write_buffer(b, 0, [])? }`,
      bad: `pub fn f() ${row} { let b = ${make}; bgame.Gpu.write_buffer(b, 0, [])?; bgame.Gpu.destroy_buffer(move b) }` },
    { name: "pipelines that are begun and never ended", why: "linear_not_consumed",
      good: `pub fn f() needs { bgame.Gpu } fails { bgame.PipelinesError } { let b = bgame.Gpu.begin_pipelines([], [])?; bgame.Gpu.end_pipelines(move b)?.free() }`,
      bad: `pub fn f() needs { bgame.Gpu } fails { bgame.PipelinesError } { let b = bgame.Gpu.begin_pipelines([], [])?; let _ = b.made() }` },
    { name: "many pipelines that nobody takes", why: "linear_not_consumed",
      good: `pub fn f(move p: bgame.Pipelines) needs { bgame.Gpu } { p.free() }`,
      bad: `pub fn f(move p: bgame.Pipelines) needs { bgame.Gpu } { let _ = p }` },
    { name: "a mesh for rays that is never destroyed", why: "linear_not_consumed",
      good: `pub fn f() ${row} { let m = ${mesh}; bgame.Gpu.destroy_ray_mesh(move m) }`,
      bad: `pub fn f() ${row} { let m = ${mesh} }` },
    { name: "a scene for rays that leaks when it can't be written", why: "linear_not_consumed",
      good: `pub fn f() ${row} { let s = ${scene}; defer bgame.Gpu.destroy_ray_scene(move s); bgame.Gpu.write_ray_scene(s, [])? }`,
      bad: `pub fn f() ${row} { let s = ${scene}; bgame.Gpu.write_ray_scene(s, [])?; bgame.Gpu.destroy_ray_scene(move s) }` },
    { name: "a mesh for rays that is destroyed twice", why: "use_after_move",
      good: `pub fn f(move m: bgame.RayMesh) needs { bgame.Gpu } { bgame.Gpu.destroy_ray_mesh(move m) }`,
      bad: `pub fn f(move m: bgame.RayMesh) needs { bgame.Gpu } { bgame.Gpu.destroy_ray_mesh(move m); bgame.Gpu.destroy_ray_mesh(move m) }` },
    { name: "a scene for rays that is built inside of a pass", why: "dot_call",
      good: `pub fn f(mut e: bgame.Encoder, s: bgame.RaySceneId) { e.build_ray_scene(s) }`,
      bad: `pub fn f(mut e: bgame.ComputePass, s: bgame.RaySceneId) { e.build_ray_scene(s) }` },
    { name: "a mesh where a scene for rays belongs", why: "type_mismatch",
      good: `pub fn f(mut e: bgame.Encoder, s: bgame.RayScene) { e.build_ray_scene(s.id()) }`,
      bad: `pub fn f(mut e: bgame.Encoder, s: bgame.RayMesh) { e.build_ray_scene(s.id()) }` },
    { name: "a buffer that is destroyed twice", why: "use_after_move",
      good: `pub fn f(move b: bgame.Buffer) needs { bgame.Gpu } { bgame.Gpu.destroy_buffer(move b) }`,
      bad: `pub fn f(move b: bgame.Buffer) needs { bgame.Gpu } { bgame.Gpu.destroy_buffer(move b); bgame.Gpu.destroy_buffer(move b) }` },
    { name: "a draw outside of a pass", why: "dot_call",
      good: `pub fn f(mut p: bgame.RenderPass) { p.draw(3, 1, 0, 0) }`,
      bad: `pub fn f(mut p: bgame.Encoder) { p.draw(3, 1, 0, 0) }` },
    { name: "a draw in a compute pass", why: "dot_call",
      good: `pub fn f(mut p: bgame.ComputePass) { p.dispatch(3, 1, 1) }`,
      bad: `pub fn f(mut p: bgame.ComputePass) { p.draw(3, 1, 0, 0) }` },
    { name: "a copy inside of a pass", why: "dot_call",
      good: `pub fn f(mut e: bgame.Encoder, a: bgame.BufferSlice, b: bgame.BufferSlice) { e.copy_buffer(a, b) }`,
      bad: `pub fn f(mut e: bgame.RenderPass, a: bgame.BufferSlice, b: bgame.BufferSlice) { e.copy_buffer(a, b) }` },
    { name: "a pass that is submitted before it ends", why: "type_mismatch",
      good: `pub fn f() ${row} { let p = ${pass}; let _ = bgame.Gpu.submit(p.end())? }`,
      bad: `pub fn f() ${row} { let p = ${pass}; let _ = bgame.Gpu.submit(move p)? }` },
    { name: "a pass that never ends", why: "linear_not_consumed",
      good: `pub fn f() ${row} { let p = ${pass}; bgame.Gpu.discard_encoder(p.end()) }`,
      bad: `pub fn f() ${row} { let p = ${pass}; p.dispatch(1, 1, 1) }` },
    { name: "a second pass while one is open", why: "use_after_move",
      good: `pub fn f(move e: bgame.Encoder) -> bgame.Encoder { let a = e.begin_compute(bgame.ComputePassDesc {}); let e = a.end(); let b = e.begin_compute(bgame.ComputePassDesc {}); b.end() }`,
      bad: `pub fn f(move e: bgame.Encoder) -> bgame.Encoder { let a = e.begin_compute(bgame.ComputePassDesc {}); let b = e.begin_compute(bgame.ComputePassDesc {}); let _ = a.end(); b.end() }` },
    { name: "a picture of the window that is never shown", why: "linear_not_consumed",
      good: `pub fn f(move s: bgame.SurfaceFrame) ${row} { bgame.Gpu.present(move s)? }`,
      bad: `pub fn f(move s: bgame.SurfaceFrame) ${row} { let _ = s.width() }` },
    { name: "an id made out of nothing", why: "privacy_violation",
      good: `pub fn f(b: bgame.Buffer) -> bgame.BufferId { b.id() }`,
      bad: `pub fn f(b: bgame.Buffer) -> bgame.BufferId { bgame.BufferId {} }` },
    { name: "a handle made out of an id", why: "privacy_violation",
      good: `pub fn f(move b: bgame.Buffer) -> bgame.Buffer { move b }`,
      bad: `pub fn f(move b: bgame.Buffer) -> bgame.Buffer { let id = b.id(); let c = bgame.Buffer { id, desc: bgame.BufferDesc { size: 4, usage: b.usage() } }; let _ = move b; move c }` },
    { name: "a fence made out of a number", why: "privacy_violation",
      good: `pub fn f(x: bgame.Fence) -> bgame.Fence { x }`,
      bad: `pub fn f(x: bgame.Fence) -> bgame.Fence { bgame.Fence { scope: 1, number: 2 } }` },
    { name: "a slice that is made longer", why: "privacy_violation",
      good: `pub fn f(s: bgame.BufferSlice) -> bgame.BufferSlice { s }`,
      bad: `pub fn f(s: bgame.BufferSlice) -> bgame.BufferSlice { bgame.BufferSlice { size: 99, ..s } }` },
    { name: "a game that goes around the rules, to the driver", why: "service_wiring",
      good: `pub fn f(b: bgame.Buffer) ${row} { bgame.Gpu.write_buffer(b, 0, [])? }`,
      bad: `pub fn f(b: bgame.Buffer) ${row} { bgame.GpuDriver.destroy_buffer(b.id()) }` },
    { name: "a worker that calls the card", why: "service_wiring",
      good: `pub fn f() needs { bgame.Gpu, std.tasks.Tasks } { std.tasks.par_for([1u64, 2]) { i => { let _ = i } }; let _ = bgame.Gpu.in_flight() }`,
      bad: `pub fn f() needs { bgame.Gpu, std.tasks.Tasks } { std.tasks.par_for([1u64, 2]) { i => { let _ = bgame.Gpu.in_flight() } } }` },
    { name: "a window that stays open", why: "linear_not_consumed",
      good: `pub fn f() needs { bgame.Window } fails { bgame.WindowError } { let w = bgame.Window.open(bgame.WindowDesc { title: "a" })?; bgame.Window.close(move w) }`,
      bad: `pub fn f() needs { bgame.Window } fails { bgame.WindowError } { let w = bgame.Window.open(bgame.WindowDesc { title: "a" })?; let _ = w.id() }` },
    { name: "a window that is closed under its card", why: "live_view",
      good: `pub fn f(move w: bgame.OpenWindow) needs { bgame.Window } { { provide { Card(w) } { Own.touch() } }; bgame.Window.close(move w) }`,
      bad: `pub fn f(move w: bgame.OpenWindow) needs { bgame.Window } { provide { Card(w) } { bgame.Window.close(move w); Own.touch() } }` },
    { name: "a stream of sound whose feed is forgotten", why: "linear_not_consumed",
      good: `pub fn f() needs { bgame.Audio } fails { bgame.AudioError } { let (s, feed) = bgame.Audio.open(bgame.AudioDesc {})?; feed.close(); bgame.Audio.close(move s) }`,
      bad: `pub fn f() needs { bgame.Audio } fails { bgame.AudioError } { let (s, feed) = bgame.Audio.open(bgame.AudioDesc {})?; bgame.Audio.close(move s) }` },
    { name: "a microphone that stays open", why: "linear_not_consumed",
      good: `pub fn f() needs { bgame.Mic } fails { bgame.MicError } { let (m, tap) = bgame.Mic.open(bgame.MicDesc {})?; tap.close(); bgame.Mic.close(move m) }`,
      bad: `pub fn f() needs { bgame.Mic } fails { bgame.MicError } { let (m, tap) = bgame.Mic.open(bgame.MicDesc {})?; tap.close(); bgame.Mic.stop(m) }` },
    { name: "a microphone whose tap is forgotten", why: "linear_not_consumed",
      good: `pub fn f() needs { bgame.Mic } fails { bgame.MicError } { let (m, tap) = bgame.Mic.open(bgame.MicDesc {})?; tap.close(); bgame.Mic.close(move m) }`,
      bad: `pub fn f() needs { bgame.Mic } fails { bgame.MicError } { let (m, tap) = bgame.Mic.open(bgame.MicDesc {})?; bgame.Mic.close(move m) }` },
    { name: "a game that starts a microphone at the driver", why: "service_wiring",
      good: `pub fn f(m: bgame.MicStream) needs { bgame.Mic } { bgame.Mic.stop(m) }`,
      bad: `pub fn f(m: bgame.MicStream) needs { bgame.Mic } { bgame.MicDriver.wake() }` },
    { name: "a thread that keeps its place", why: "linear_not_consumed",
      good: `pub fn f() needs { bgame.ThreadPlaces } { let p = bgame.ThreadPlaces.take(.Sound); bgame.ThreadPlaces.leave(move p) }`,
      bad: `pub fn f() needs { bgame.ThreadPlaces } { let p = bgame.ThreadPlaces.take(.Sound); let _ = p.missing() }` },
    { name: "a game that ends a place at the driver", why: "service_wiring",
      good: `pub fn f(move p: bgame.ThreadPlace) needs { bgame.ThreadPlaces } { bgame.ThreadPlaces.leave(move p) }`,
      bad: `pub fn f(p: bgame.HeldPlace) needs { bgame.ThreadPlaces } { bgame.ThreadPlaceDriver.leave(p) }` },
    { name: "a place that goes to another thread", why: "trait_impl",
      good: `pub fn f(c: std.sync.Channel<bgame.AudioFeed>, move p: bgame.AudioFeed) { match move c.send(move p) { .Ok(_) => {}, .Err(.Closed(x) | .Full(x)) => x.close() } }`,
      bad: `pub fn f(c: std.sync.Channel<bgame.ThreadPlace>, move p: bgame.ThreadPlace) needs { bgame.ThreadPlaces } { match move c.send(move p) { .Ok(_) => {}, .Err(.Closed(x) | .Full(x)) => bgame.ThreadPlaces.leave(move x) } }` },
    { name: "a place that a task gives to the one that started it", why: "worker_violation",
      good: `pub fn f() needs { bgame.ThreadPlaces, std.tasks.Tasks } { scope { let t = fork { let p = bgame.ThreadPlaces.take(.Sound); bgame.ThreadPlaces.leave(move p); true }; let _ = t.join_ok() } }`,
      bad: `pub fn f() needs { bgame.ThreadPlaces, std.tasks.Tasks } { scope { let t = fork { bgame.ThreadPlaces.take(.Sound) }; bgame.ThreadPlaces.leave(t.join_ok()) } }` },
    { name: "a place that a task uses of the one that started it", why: "worker_violation",
      good: `pub fn f() needs { bgame.ThreadPlaces, std.tasks.Tasks } { scope { let t = fork { let p = bgame.ThreadPlaces.take(.Sound); let had = p.missing() is .None; bgame.ThreadPlaces.leave(move p); had }; let _ = t.join_ok() } }`,
      bad: `pub fn f() needs { bgame.ThreadPlaces, std.tasks.Tasks } { let p = bgame.ThreadPlaces.take(.Sound); scope { let t = fork { p.missing() is .None }; let _ = t.join_ok() }; bgame.ThreadPlaces.leave(move p) }` },
    { name: "a handle of Vulkan made out of a number", why: "privacy_violation",
      good: `pub fn f(i: bgame.VkInstance) -> bgame.VkInstance { i }`,
      bad: `pub fn f(i: bgame.VkInstance) -> bgame.VkInstance { bgame.VkInstance { raw: 5 } }` },
    { name: "a bag that is never freed", why: "linear_not_consumed",
      good: `pub fn f() needs { bgame.Gpu } { let b = bgame.GpuBag.new(); b.free() }`,
      bad: `pub fn f() needs { bgame.Gpu } { let b = bgame.GpuBag.new() }` },
    { name: "a bag that leaks when something can't be made", why: "linear_not_consumed",
      good: `pub fn f(d: bgame.BufferDesc) -> bgame.GpuBag ${row} { let b = bgame.GpuBag.new(); errdefer b.free(); let _ = b.create_buffer(d)?; b }`,
      bad: `pub fn f(d: bgame.BufferDesc) -> bgame.GpuBag ${row} { let b = bgame.GpuBag.new(); let _ = b.create_buffer(d)?; b }` },
    { name: "a bag that is used after it was freed", why: "use_after_move",
      good: `pub fn f(move b: bgame.GpuBag, d: bgame.BufferDesc) ${row} { let made = try b.create_buffer(d); b.free(); let _ = made? }`,
      bad: `pub fn f(move b: bgame.GpuBag, d: bgame.BufferDesc) ${row} { b.free(); let _ = b.create_buffer(d)? }` },
    { name: "a buffer that is destroyed though a bag has it", why: "use_after_move",
      good: `pub fn f(mut b: bgame.GpuBag, move x: bgame.Buffer) -> bgame.BagBuffer { b.keep_buffer(move x) }`,
      bad: `pub fn f(mut b: bgame.GpuBag, move x: bgame.Buffer) -> bgame.BagBuffer needs { bgame.Gpu } { let kept = b.keep_buffer(move x); bgame.Gpu.destroy_buffer(move x); kept }` },
    { name: "a bag's buffer made out of a slice", why: "privacy_violation",
      good: `pub fn f(b: bgame.BagBuffer) -> bgame.BufferSlice { b.whole() }`,
      bad: `pub fn f(s: bgame.BufferSlice) -> bgame.BagBuffer { bgame.BagBuffer { at: 0, all: s } }` },
    { name: "times that are never freed", why: "linear_not_consumed",
      good: `pub fn f() ${row} { let t = bgame.PassTimes<u32>.new(4)?; t.free() }`,
      bad: `pub fn f() ${row} { let t = bgame.PassTimes<u32>.new(4)? }` },
    { name: "a part's time under another part's name", why: "type_mismatch",
      good: `pub fn f(t: bgame.PassTimes<u32>) -> f64 { t.of(3) }`,
      bad: `pub fn f(t: bgame.PassTimes<u32>) -> f64 { t.of("shadows") }` },

    // The core.
    { name: "an entity made out of numbers", why: "privacy_violation",
      good: `pub fn f(mut w: bgame.World) -> bgame.Entity { w.spawn() }`,
      bad: `pub fn f(mut w: bgame.World) -> bgame.Entity { bgame.Entity { idx: 0, gen: 1 } }` },
    { name: "a seat made out of a number", why: "privacy_violation",
      good: `pub fn f() -> Option<bgame.Seat> { bgame.Seat.of(9) }`,
      bad: `pub fn f() -> Option<bgame.Seat> { .Some(bgame.Seat { at: 9 }) }` },
    { name: "a step made out of a number", why: "privacy_violation",
      good: `pub fn f(n: u32) -> Option<bgame.Step> { bgame.Step.of(n) }`,
      bad: `pub fn f(n: u32) -> Option<bgame.Step> { .Some(bgame.Step { n }) }` },
    { name: "a cell that a grid didn't give", why: "privacy_violation",
      good: `pub fn f(g: bgame.NavGrid) -> Option<bgame.Cell> { g.cell(3, 4) }`,
      bad: `pub fn f(g: bgame.NavGrid) -> Option<bgame.Cell> { .Some(bgame.Cell { x: 3, y: 4 }) }` },
    { name: "a node made out of a number", why: "privacy_violation",
      good: `pub fn f(m: bgame.Model) -> Option<bgame.NodeId> { m.find_node("hand") }`,
      bad: `pub fn f(m: bgame.Model) -> Option<bgame.NodeId> { .Some(bgame.NodeId { i: 3 }) }` },
    { name: "a row changed behind the walk's back", why: "sealed_field_read",
      good: `pub fn f(mut p: bgame.Page, s: bgame.Step) { p.row.step = s }`,
      bad: `pub fn f(mut p: bgame.Page, s: bgame.Step) { p.row.v.clear() }` },
    { name: "a clip in place of a node", why: "type_mismatch",
      good: `pub fn f(p: bgame.Pose, id: bgame.NodeId) -> bgame.NodePlace { p.local(id) }`,
      bad: `pub fn f(p: bgame.Pose, id: bgame.ClipId) -> bgame.NodePlace { p.local(id) }` },
    { name: "a page that is filled and never finished", why: "linear_not_consumed",
      good: `pub fn f(move p: bgame.Page, s: bgame.Step) -> bgame.Page { let w = (move p).tell(s); w.part(); (move w).done() }`,
      bad: `pub fn f(move p: bgame.Page, s: bgame.Step) { let w = (move p).tell(s); w.part() }` },
    { name: "a page that is read and never finished", why: "linear_not_consumed",
      good: `pub fn f(move p: bgame.Page) -> bgame.Page { let w = (move p).read(); w.part(); (move w).done() }`,
      bad: `pub fn f(move p: bgame.Page) { let w = (move p).read(); w.part() }` },
    { name: "a page that is read while it is filled", why: "use_after_move",
      good: `pub fn f(move p: bgame.Page, s: bgame.Step) -> bgame.Reading { let w = (move p).tell(s); let q = (move w).done(); (move q).read() }`,
      bad: `pub fn f(move p: bgame.Page, s: bgame.Step) -> bgame.Reading { let w = (move p).tell(s); let _ = (move w).done(); (move p).read() }` },
    { name: "a recorder that goes on after it was saved", why: "use_after_move",
      good: `pub fn f(move r: bgame.Recorder) -> bool fails { bgame.PenFull } { let due = r.is_due(); let _ = (move r).save()?; due }`,
      bad: `pub fn f(move r: bgame.Recorder) -> bool fails { bgame.PenFull } { let _ = (move r).save()?; r.is_due() }` },
    { name: "a player who joins with what became of the last attempt", why: "use_after_move",
      good: `pub fn f<G: bgame.Playable>(move j: bgame.Joining<G>, b: [u8]) -> bgame.Joined<G> { (move j).hear(b) }`,
      bad: `pub fn f<G: bgame.Playable>(move j: bgame.Joining<G>, b: [u8]) -> bgame.Joined<G> { let _ = (move j).hear(b); (move j).hear(b) }` },
    { name: "a removal while going through a column", why: "live_view",
      good: `pub fn f(mut c: bgame.Column<u32>) { c.retain { e, n => n > 3 } }`,
      bad: `pub fn f(mut c: bgame.Column<u32>) { for e in c.entities() { let _ = c.remove(e) } }` },
    { name: "a way that is kept while another is looked for", why: "live_view",
      good: `pub fn f(mut p: bgame.PathFinder, g: bgame.NavGrid, a: bgame.Cell, b: bgame.Cell) -> u64 { let n = match p.find(g, a, b) { .Some(w) => w.len(), .None => 0 }; let _ = p.find(g, b, a); n }`,
      bad: `pub fn f(mut p: bgame.PathFinder, g: bgame.NavGrid, a: bgame.Cell, b: bgame.Cell) -> u64 { let way = p.find(g, a, b); let _ = p.find(g, b, a); match way { .Some(w) => w.len(), .None => 0 } }` },
    { name: "more bits at once than a pen takes", why: "contract_violation_static",
      good: `pub fn f(mut o: bgame.Pen) { o.put(1, 48) }`,
      bad: `pub fn f(mut o: bgame.Pen) { o.put(1, 49) }` },
    { name: "a reader of bytes that are gone", why: "view_escapes",
      good: `pub fn f(b: Vec<u8>) -> bgame.Reader from { b } { bgame.Reader.of(b) }`,
      bad: `pub fn f() -> bgame.Reader { let b: Vec<u8> = [1]; bgame.Reader.of(b) }` },
];

const shared = `namespace outside
pub service Own { fn touch() }
pub layer Card(w: bgame.OpenWindow): Own { fn touch() { let _ = w.id() } }
`;
const lines = (code) => code.replaceAll("; ", "\n    ");

const root = mkdtempSync(join(tmpdir(), "bgame-refused-"));
const env = { ...process.env, BLOOD_TOOLCHAIN_AUTO: "0" };

const run = (args, cwd) => new Promise((done) => execFile(blood, args, { cwd, env }, (error, out, err) => done({ ok: !error, text: out + err })));

// A workspace of the contract and an empty package next to it, with its lock.
async function prepare() {
    const dir = join(root, "base");
    mkdirSync(join(dir, "outside"), { recursive: true });
    const skipped = /[\\/](tests|refused|fixtures|examples|pkg|docs|tools|build|\.[^\\/]*|[^\\/]*_tests\.blood)$/;
    cpSync(contract, join(dir, "contract"), { recursive: true, filter: (p) => p === contract || !skipped.test(p) });
    const name = readFileSync(join(contract, "package.blood"), "utf8").match(/name: "([^"]*)"/)[1];
    writeFileSync(join(dir, "workspace.blood"), `Workspace { members: ["contract", "outside"], ${toolchain[0]} }\n`);
    writeFileSync(join(dir, "outside/package.blood"), `Package { name: "outside", caps: [], deps: [Dep { name: "${name}", caps: [] }] }\n`);
    const locked = await run(["pkg", "lock"], dir);
    if (!locked.ok) throw new Error(locked.text);
    return dir;
}

// All in one folder, one after the other: Blood remembers what it checked by folder, and the core takes it
// more than a minute, a changed case seconds.
function check(dir, code) {
    writeFileSync(join(dir, "outside/case.blood"), shared + code);
    return run(["check"], dir);
}

let failed = 0;
const say = (ok, name, text) => {
    if (!ok) failed += 1;
    console.log(`${ok ? "ok     " : "FAILED "}${name}${ok ? "" : `\n${text}`}`);
};
try {
    const named = (kind) => cases.map((c, i) => ({ ...c, code: lines(c[kind]).replace(/fn f(?=[<(])/, `fn f${i}`), id: `outside.f${i})` }));
    const base = await prepare();
    // Blood stops at the first of its stages that refuses something, so each kind of error has a run of its own.
    const kinds = [...new Set(cases.map((c) => c.why))];
    const fine = await check(base, named("good").map((c) => c.code).join("\n"));
    const results = [];
    for (const why of kinds) results.push(await check(base, named("bad").filter((c) => c.why === why).map((c) => c.code).join("\n")));
    say(fine.ok, "the good twins compile", fine.text);
    for (const c of named("bad")) {
        const { text } = results[kinds.indexOf(c.why)];
        say(text.split("\n").some((l) => /^\[\w+\] rejected (\w+)/.exec(l)?.[1] === c.why && l.includes(c.id)), `refused: ${c.name}`, text);
    }
} finally {
    rmSync(root, { recursive: true, force: true });
}
console.log(failed ? `${failed} failed` : `${cases.length} programs refused`);
process.exit(failed ? 1 : 0);
