// For `main.blood`. Helpers that leave by several returns, some of them inside loops, as a march through
// a landscape has them. The picture means nothing.
struct View { size: vec2f, time: f32, blobs: u32 }
struct Hit { at: vec3f, normal: vec3f, far: f32, kind: u32 }

@group(0) @binding(0) var<uniform> view: View;
@group(0) @binding(1) var<storage, read> heights: array<f32>;
@group(0) @binding(2) var<storage, read> blobs: array<vec4f>;
@group(0) @binding(3) var maps: texture_depth_2d_array;
@group(0) @binding(4) var nearer: sampler_comparison;
@group(1) @binding(0) var<storage, read_write> lit: array<vec4f>;

const SIDE = 64;

fn stored(at: vec2i) -> f32 {
    if (at.x < 0 || at.y < 0) { return 0.0; }
    if (at.x >= SIDE || at.y >= SIDE) { return 0.0; }
    return heights[at.y * SIDE + at.x];
}

fn height(at: vec2f) -> f32 {
    let cell = vec2i(floor(at));
    if (any(cell < vec2i(-1)) || any(cell > vec2i(SIDE))) { return 0.0; }
    let part = smoothstep(vec2f(0.0), vec2f(1.0), fract(at));
    let near = mix(stored(cell), stored(cell + vec2i(1, 0)), part.x);
    let far = mix(stored(cell + vec2i(0, 1)), stored(cell + vec2i(1, 1)), part.x);
    return mix(near, far, part.y);
}

fn slope(at: vec2f) -> vec3f {
    let x = height(at + vec2f(0.1, 0.0)) - height(at - vec2f(0.1, 0.0));
    let z = height(at + vec2f(0.0, 0.1)) - height(at - vec2f(0.0, 0.1));
    return normalize(vec3f(-x, 0.2, -z));
}

/// The first blob on the way, or `kind` 0.
fn blob(start: vec3f, way: vec3f, most: f32) -> Hit {
    var best = Hit(start, vec3f(0.0), most, 0u);
    for (var i = 0u; i < view.blobs; i++) {
        let b = blobs[i];
        let to = b.xyz - start;
        let along = dot(to, way);
        if (along < 0.0) { continue; }
        let off = dot(to, to) - along * along;
        if (off > b.w * b.w) { continue; }
        let far = along - sqrt(b.w * b.w - off);
        if (far < 0.0) { return Hit(start, -way, 0.0, 2u); }
        if (far < best.far) {
            let at = start + way * far;
            best = Hit(at, (at - b.xyz) / b.w, far, 2u);
        }
    }
    return best;
}

/// The landscape. It is left in the middle of a step, in the middle of the search behind it, or at the end.
fn ground(start: vec3f, way: vec3f, most: f32) -> Hit {
    var far = 0.0;
    var step = 0.25;
    for (var i = 0; i < 96; i++) {
        let at = start + way * far;
        if (far > most) { return Hit(at, vec3f(0.0), most, 0u); }
        if (at.y > 9.0 && way.y > 0.0) { return Hit(at, vec3f(0.0), most, 0u); }
        let above = at.y - height(at.xz);
        if (above < 0.0) {
            var near = far - step;
            for (var k = 0; k < 6; k++) {
                let middle = (near + far) * 0.5;
                let there = start + way * middle;
                let over = there.y - height(there.xz);
                if (abs(over) < 0.002) { return Hit(there, slope(there.xz), middle, 1u); }
                if (over < 0.0) { far = middle; } else { near = middle; }
            }
            let there = start + way * far;
            return Hit(there, slope(there.xz), far, 1u);
        }
        step = max(0.1, above * 0.5);
        far += step;
    }
    return Hit(start + way * far, vec3f(0.0), most, 0u);
}

fn trace(start: vec3f, way: vec3f, most: f32) -> Hit {
    let b = blob(start, way, most);
    if (b.kind != 0u && b.far < 0.5) { return b; }
    let g = ground(start, way, b.far);
    if (g.kind == 0u) { return b; }
    return g;
}

fn shadow(at: vec3f, sun: vec3f) -> f32 {
    if (blob(at, sun, 60.0).kind != 0u) { return 0.0; }
    var light = 1.0;
    var far = 0.3;
    for (var i = 0; i < 24; i++) {
        let p = at + sun * far;
        if (p.y > 9.0) { return light; }
        let above = p.y - height(p.xz);
        if (above < 0.0) { return 0.0; }
        light = min(light, 6.0 * above / far);
        far += max(0.2, above);
    }
    return light;
}

fn color(start: vec3f, way: vec3f) -> vec3f {
    let sun = normalize(vec3f(0.6, 0.5, sin(view.time)));
    let sky = mix(vec3f(0.7, 0.8, 0.9), vec3f(0.2, 0.4, 0.8), saturate(way.y));
    var from_ = start;
    var to = way;
    var left = vec3f(1.0);
    var sum = vec3f(0.0);
    for (var i = 0; i < 3; i++) {
        let hit = trace(from_, to, 90.0);
        if (hit.kind == 0u) { return sum + left * sky; }
        let light = max(dot(hit.normal, sun), 0.0) * shadow(hit.at + hit.normal * 0.02, sun) + 0.15;
        if (hit.kind == 1u) { return sum + left * light * mix(vec3f(0.3, 0.5, 0.2), vec3f(0.6), saturate(hit.at.y * 0.2)); }
        sum += left * light * 0.3;
        left *= 0.6;
        from_ = hit.at + hit.normal * 0.02;
        to = reflect(to, hit.normal);
    }
    return sum;
}

const AROUND = array<vec3f, 16>(vec3f(0.1, 0.9, 0.2), vec3f(-0.5, 0.6, 0.3), vec3f(0.7, 0.4, -0.2), vec3f(0.2, 0.3, 0.8), vec3f(-0.8, 0.2, -0.3), vec3f(0.4, 0.8, 0.4), vec3f(-0.1, 0.5, -0.8), vec3f(0.6, 0.6, 0.5), vec3f(-0.3, 0.9, -0.1), vec3f(0.9, 0.3, 0.1), vec3f(-0.6, 0.4, 0.6), vec3f(0.3, 0.7, -0.6), vec3f(-0.4, 0.3, 0.7), vec3f(0.5, 0.2, 0.8), vec3f(-0.7, 0.7, 0.1), vec3f(0.0, 0.4, 0.9));
/// How open a place is to the sky.
fn open(at: vec3f, normal: vec3f) -> f32 {
    var sum = 0.0;
    for (var i = 0u; i < 16u; i++) {
        let way = AROUND[(i * 7u + u32(at.x * 8.0)) % 16u];
        if (dot(way, normal) < 0.0) { continue; }
        for (var k = 1; k < 5; k++) {
            let p = at + way * f32(k) * 0.4;
            if (p.y > 9.0) { break; }
            if (p.y < height(p.xz)) { sum += 1.0; break; }
        }
        if (sum > 12.0) { return 0.1; }
    }
    return 1.0 - sum / 16.0;
}

/// The light at a place: from the sun, and from a lamp that walks through the valleys.
fn light_at(hit: Hit) -> f32 {
    let sun = normalize(vec3f(0.6, 0.5, sin(view.time)));
    let at = hit.at + hit.normal * 0.02;
    let lamp = vec3f(32.0 + 20.0 * cos(view.time), 6.0, 32.0) - at;
    var sum = 0.3 * open(at, hit.normal) + max(dot(hit.normal, sun), 0.0) * shadow(at, sun);
    if (dot(lamp, hit.normal) <= 0.0) { return sum; }
    if (trace(at, normalize(lamp), length(lamp)).kind != 0u) { return sum; }
    return sum + 4.0 / length(lamp);
}

fn color_lamp(start: vec3f, way: vec3f) -> vec3f {
    let sky = mix(vec3f(0.7, 0.8, 0.9), vec3f(0.2, 0.4, 0.8), saturate(way.y));
    let first = trace(start, way, 90.0);
    if (first.kind == 0u) { return sky; }
    let light = light_at(first);
    if (first.kind == 1u) { return light * mix(vec3f(0.3, 0.5, 0.2), vec3f(0.6), saturate(first.at.y * 0.2)); }
    let second = trace(first.at + first.normal * 0.02, reflect(way, first.normal), 90.0);
    if (second.kind == 0u) { return light * 0.3 + 0.6 * sky; }
    return light * 0.3 + 0.6 * light_at(second) * vec3f(0.4, 0.5, 0.3);
}

const EYE = vec3f(32.0, 8.0, -4.0);
fn way_of(pixel: vec2f) -> vec3f {
    let at = (pixel / view.size * 2.0 - 1.0) * vec2f(1.6, -0.9);
    return normalize(vec3f(at.x, at.y - 0.35, 1.2));
}

@vertex fn cover(@builtin(vertex_index) i: u32) -> @builtin(position) vec4f {
    return vec4f(f32(i & 1u) * 4.0 - 1.0, f32(i >> 1u) * 4.0 - 1.0, 0.0, 1.0);
}

/// Mirrors and one sun: every helper is called from one or two places.
@fragment fn paint(@builtin(position) at: vec4f) -> @location(0) vec4f {
    return vec4f(color(EYE, way_of(at.xy)), 1.0);
}
@compute @workgroup_size(8, 8) fn fill(@builtin(global_invocation_id) id: vec3u) {
    let size = vec2u(view.size);
    if (any(id.xy >= size)) { return; }
    lit[id.y * size.x + id.x] = vec4f(color(EYE, way_of(vec2f(id.xy) + 0.5)), 1.0);
}

/// A lamp and the open sky as well: the same helpers from more places, and a table that is read inside a loop.
@fragment fn paint_lamp(@builtin(position) at: vec4f) -> @location(0) vec4f {
    return vec4f(color_lamp(EYE, way_of(at.xy)), 1.0);
}
@compute @workgroup_size(8, 8) fn fill_lamp(@builtin(global_invocation_id) id: vec3u) {
    let size = vec2u(view.size);
    if (any(id.xy >= size)) { return; }
    lit[id.y * size.x + id.x] = vec4f(color_lamp(EYE, way_of(vec2f(id.xy) + 0.5)), 1.0);
}

/// A blur by hand: loops with a fixed number of turns and nothing in the way, which a driver can unroll.
fn color_sum(pixel: vec2f) -> vec3f {
    let at = vec2i(pixel / view.size * f32(SIDE - 16));
    var sum = vec3f(0.0);
    for (var y = 0; y < 16; y++) {
        for (var x = 0; x < 16; x++) {
            let h = heights[(at.y + y) * SIDE + at.x + x];
            sum += h * vec3f(1.0, f32(x) / 16.0, f32(y) / 16.0);
        }
    }
    return sum / 1024.0;
}
@fragment fn paint_sum(@builtin(position) at: vec4f) -> @location(0) vec4f {
    return vec4f(color_sum(at.xy), 1.0);
}
@compute @workgroup_size(8, 8) fn fill_sum(@builtin(global_invocation_id) id: vec3u) {
    let size = vec2u(view.size);
    if (any(id.xy >= size)) { return; }
    lit[id.y * size.x + id.x] = vec4f(color_sum(vec2f(id.xy) + 0.5), 1.0);
}

/// What the maps hold: squares here and there, each at a depth of its own.
@vertex fn block(@builtin(vertex_index) i: u32, @builtin(instance_index) n: u32) -> @builtin(position) vec4f {
    let corner = vec2f(f32((0x32u >> i) & 1u), f32((0x2cu >> i) & 1u));
    let place = fract(vec3f(0.6180340, 0.7548777, 0.5698403) * f32(n));
    return vec4f(place.xy * 2.0 - 1.0 + (corner - 0.5) * 0.15, place.z, 1.0);
}

/// Shadow maps: 32 looks at a list of depths, which is `textureSampleCompareLevel` and nothing else.
fn color_shadow(pixel: vec2f) -> vec3f {
    let at = pixel / view.size;
    var sum = vec3f(0.0);
    for (var i = 0u; i < 32u; i++) {
        let turn = f32(i) * 2.4;
        let off = vec2f(cos(turn), sin(turn)) * f32(i) * 0.0004;
        sum[i % 3u] += textureSampleCompareLevel(maps, nearer, at + off, i % 4u, 0.5);
    }
    return sum / 11.0;
}
@fragment fn paint_shadow(@builtin(position) at: vec4f) -> @location(0) vec4f {
    return vec4f(color_shadow(at.xy), 1.0);
}
@compute @workgroup_size(8, 8) fn fill_shadow(@builtin(global_invocation_id) id: vec3u) {
    let size = vec2u(view.size);
    if (any(id.xy >= size)) { return; }
    lit[id.y * size.x + id.x] = vec4f(color_shadow(vec2f(id.xy) + 0.5), 1.0);
}

// A filter by hand: 49 places of a depth map around a pixel, each loaded. Some lie outside.
fn color_loads(pixel: vec2u) -> vec3f {
    let at = vec2i(pixel) / 2;
    let own = textureLoad(maps, at, 0, 0);
    var sum = 0.0;
    var all = 0.0;
    for (var y = -3; y <= 3; y++) {
        for (var x = -3; x <= 3; x++) {
            let d = textureLoad(maps, at + vec2i(x, y), 0, 0);
            let w = exp(-abs(d - own) * 20.0);
            sum += d * w;
            all += w;
        }
    }
    return vec3f(sum / all);
}
@fragment fn paint_loads(@builtin(position) at: vec4f) -> @location(0) vec4f {
    return vec4f(color_loads(vec2u(at.xy)), 1.0);
}
@compute @workgroup_size(8, 8) fn fill_loads(@builtin(global_invocation_id) id: vec3u) {
    let size = vec2u(view.size);
    if (any(id.xy >= size)) { return; }
    lit[id.y * size.x + id.x] = vec4f(color_loads(id.xy), 1.0);
}

// A walk through a tree with the places still to go to on a stack, as rays through boxes have it. For drivers that are slow with an
// array of an invocation's own.
var<private> stack: array<u32, 32>;

fn walk(seed: u32) -> f32 {
    var sum = 0.0;
    var top = 0u;
    var at = 1u;
    for (var i = 0u; i < 300u; i++) {
        let h = heights[at % 4096u];
        sum += h;
        if (at < 2048u && h * 97.0 > f32((seed ^ at) % 256u)) {
            stack[top] = at * 2u + 1u;
            top++;
            at = at * 2u;
        } else {
            if (top == 0u) { break; }
            top--;
            at = stack[top];
        }
    }
    return sum * 0.01;
}

fn color_stack(pixel: vec2u) -> vec3f {
    let seed = pixel.x * 7u + pixel.y * 13u;
    return vec3f(walk(seed), walk(seed + 51u), walk(seed + 119u));
}

@fragment fn paint_stack(@builtin(position) at: vec4f) -> @location(0) vec4f {
    return vec4f(color_stack(vec2u(at.xy)), 1.0);
}
@compute @workgroup_size(8, 8) fn fill_stack(@builtin(global_invocation_id) id: vec3u) {
    let size = vec2u(view.size);
    if (any(id.xy >= size)) { return; }
    lit[id.y * size.x + id.x] = vec4f(color_stack(id.xy), 1.0);
}
