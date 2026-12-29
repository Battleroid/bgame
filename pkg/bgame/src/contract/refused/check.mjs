// Programs that must not compile, each next to its twin that must.
//
//     node pkg/bgame/src/contract/refused/check.mjs [path to blood.exe]
//
// Every case is a function in a package outside of the contract, where a game or a backend stands. `good`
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
const pass = "bgame.Gpu.begin_encoder().begin_compute(bgame.ComputePassDesc {})";

const cases = [
    { name: "a buffer that is never destroyed", why: "linear_not_consumed",
      good: `pub fn f() ${row} { let b = ${make}; bgame.Gpu.destroy_buffer(move b) }`,
      bad: `pub fn f() ${row} { let b = ${make} }` },
    { name: "a buffer that leaks when something after it fails", why: "linear_not_consumed",
      good: `pub fn f() ${row} { let b = ${make}; defer bgame.Gpu.destroy_buffer(move b); bgame.Gpu.write_buffer(b, 0, [])? }`,
      bad: `pub fn f() ${row} { let b = ${make}; bgame.Gpu.write_buffer(b, 0, [])?; bgame.Gpu.destroy_buffer(move b) }` },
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

function check(base, at, code) {
    const dir = join(root, String(at));
    cpSync(base, dir, { recursive: true });
    writeFileSync(join(dir, "outside/case.blood"), shared + code);
    return run(["check"], dir);
}

let failed = 0;
const say = (ok, name, text) => {
    if (!ok) failed += 1;
    console.log(`${ok ? "ok     " : "FAILED "}${name}${ok ? "" : `\n${text}`}`);
};
try {
    const named = (kind) => cases.map((c, i) => ({ ...c, code: lines(c[kind]).replace("fn f(", `fn f${i}(`), id: `outside.f${i})` }));
    const base = await prepare();
    // Blood stops at the first of its stages that refuses something, so each kind of error has a run of its own.
    const kinds = [...new Set(cases.map((c) => c.why))];
    const [fine, ...results] = await Promise.all([
        check(base, "good", named("good").map((c) => c.code).join("\n")),
        ...kinds.map((why) => check(base, why, named("bad").filter((c) => c.why === why).map((c) => c.code).join("\n"))),
    ]);
    say(fine.ok, "the good twins compile", fine.text);
    for (const c of named("bad")) {
        const { text } = results[kinds.indexOf(c.why)];
        say(text.split("\n").some((l) => l.includes(` ${c.why}: `) && l.includes(c.id)), `refused: ${c.name}`, text);
    }
} finally {
    rmSync(root, { recursive: true, force: true });
}
console.log(failed ? `${failed} failed` : `${cases.length} programs refused`);
process.exit(failed ? 1 : 0);
