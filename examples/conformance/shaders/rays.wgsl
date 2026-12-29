// Rays that the program asks for, met by the card's own units. Backends without them get no code of this file.
enable wgpu_ray_query;

struct Ask {
    start: vec3f,
    least: f32,
    way: vec3f,
    most: f32,
    mask: u32,
    /// `RAY_FLAG_*`. 0 finds the nearest, and sees only what was built opaque.
    flags: u32,
    /// For `many`: the mip that it loads from.
    level: i32,
    spare: u32,
}
struct Seen {
    /// 0: nothing, 1: a triangle. All else is 0 where there is nothing.
    kind: u32,
    /// What the program gave to the instance.
    number: u32,
    /// Its place in the scene's list.
    instance: u32,
    triangle: u32,
    /// How much of the second and third corner is in the place.
    share: vec2f,
    far: f32,
    /// Whether the corners go around counterclockwise, seen from where the ray starts, in the mesh's own space.
    front: u32,
    /// The place that was met, as the mesh has it.
    own: vec3f,
    spare: u32,
}
@group(0) @binding(0) var<storage, read> asked: array<Ask>;
@group(0) @binding(1) var<storage, read_write> seen: array<Seen>;
@group(0) @binding(2) var world: acceleration_structure;
@group(0) @binding(3) var picture: texture_2d<f32>;
@group(0) @binding(4) var<storage, read_write> counts: array<vec2u>;
@group(0) @binding(5) var<storage, read_write> corners: array<f32>;

fn ray_of(ask: Ask) -> RayDesc { return RayDesc(ask.flags, ask.mask, ask.least, ask.most, ask.start, ask.way); }

/// One ray for each that is asked for.
@compute @workgroup_size(64)
fn look(@builtin(global_invocation_id) id: vec3u) {
    if (id.x >= arrayLength(&asked)) { return; }
    let ask = asked[id.x];
    var q: ray_query;
    rayQueryInitialize(&q, world, ray_of(ask));
    while (rayQueryProceed(&q)) {}
    let hit = rayQueryGetCommittedIntersection(&q);
    var s = Seen();
    if (hit.kind != RAY_QUERY_INTERSECTION_NONE) {
        let place = ask.start + ask.way * hit.t;
        s = Seen(hit.kind, hit.instance_custom_data, hit.instance_index, hit.primitive_index, hit.barycentrics, hit.t, u32(hit.front_face), hit.world_to_object * vec4f(place, 1.0), 0u);
    }
    seen[id.x] = s;
}

/// Eight rays in one loop, with a load from a texture beside each. The first number has a bit for each ray that meets
/// something, the second is the sum of what was loaded.
@compute @workgroup_size(64)
fn many(@builtin(global_invocation_id) id: vec3u) {
    if (id.x * 8u + 7u >= arrayLength(&asked)) { return; }
    var met = 0u;
    var sum = 0.0;
    for (var i = 0u; i < 8u; i++) {
        let ask = asked[id.x * 8u + i];
        var q: ray_query;
        rayQueryInitialize(&q, world, ray_of(ask));
        while (rayQueryProceed(&q)) {}
        if (rayQueryGetCommittedIntersection(&q).kind != RAY_QUERY_INTERSECTION_NONE) { met |= 1u << i; }
        sum += textureLoad(picture, vec2u(i, 0u), ask.level).x;
    }
    counts[id.x] = vec2u(met, u32(sum));
}

/// Moves all corners by the start of the first ray.
@compute @workgroup_size(64)
fn push(@builtin(global_invocation_id) id: vec3u) {
    if (id.x >= arrayLength(&corners)) { return; }
    corners[id.x] += asked[0].start[id.x % 3u];
}
