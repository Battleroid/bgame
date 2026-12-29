// Arrays that each invocation has for itself. They are read before anything is written, and again when all others of the group have
// written theirs.
struct Place { at: vec3f, far: u32 }
var<private> stack: array<u32, 16>;
var<private> begun: array<u32, 4> = array<u32, 4>(5u, 5u, 5u, 5u);
var<private> places: array<Place, 3>;
@group(0) @binding(0) var<storage, read_write> seen: array<vec4u>;

@compute @workgroup_size(8, 2) fn own(@builtin(global_invocation_id) id: vec3u) {
    let n = id.y * 8u + id.x;
    var before = 0u;
    for (var i = 0u; i < 16u; i++) { before += stack[(n + i) % 16u]; }
    let first = begun[n % 4u];
    let place = places[n % 3u];
    before += place.far + u32(place.at.y);
    for (var i = 0u; i < 16u; i++) { stack[(n + i) % 16u] = n * 16u + i; }
    begun[n % 4u] = n;
    places[n % 3u] = Place(vec3f(f32(n) + 0.5), n + 7u);
    storageBarrier();
    workgroupBarrier();
    var after = 0u;
    for (var i = 0u; i < 16u; i++) { after += stack[i] * (i + 1u); }
    let mine = places[n % 3u];
    seen[n] = vec4u(before, first, after, begun[n % 4u] + begun[(n + 1u) % 4u] + mine.far + u32(mine.at.y * 2.0));
}
