// Tiles in layers one behind the other, with and without a `discard`: src/discard.blood.
struct Scene {
    // So many tiles beside each other, both ways, cover the picture in each layer.
    tiles: u32,
    layers: u32,
    // 1: all layers of a tile, then the next tile. 0: all tiles of a layer, then the next layer. The nearest comes first.
    stacked: u32,
    // What the fragment shader has to do, in turns of a loop.
    work: u32,
    // Pixels where the leaf's alpha is below it are left out.
    cut: f32,
}
@group(0) @binding(0) var<uniform> scene: Scene;
@group(0) @binding(1) var leaf: texture_2d<f32>;
@group(0) @binding(2) var smooth_leaf: sampler;

// `@invariant`: a pass that tests with `Equal` needs the very same depth from another pipeline.
struct Seen { @builtin(position) @invariant at: vec4f, @location(0) uv: vec2f, @location(1) color: vec3f }

@vertex fn sheet(@builtin(vertex_index) v: u32, @builtin(instance_index) i: u32) -> Seen {
    var corners = array<vec2f, 6>(vec2f(0, 0), vec2f(1, 0), vec2f(1, 1), vec2f(0, 0), vec2f(1, 1), vec2f(0, 1));
    let many = scene.tiles * scene.tiles;
    var layer = i / many;
    var place = i % many;
    if (scene.stacked != 0) { layer = i % scene.layers; place = i / scene.layers; }
    let uv = (vec2f(vec2u(place % scene.tiles, place / scene.tiles)) + corners[v]) / f32(scene.tiles);
    let depth = f32(layer + 1) / f32(scene.layers + 1);
    return Seen(vec4f(uv * 2 - 1, depth, 1), uv, vec3f(depth, uv));
}

struct Four { @location(0) a: vec4f, @location(1) b: vec4f, @location(2) c: vec4f, @location(3) d: vec4f }
fn four(s: Seen, leaf_here: vec4f) -> Four {
    var c = s.color;
    for (var i = 0u; i < scene.work; i++) { c = fract(c * 1.7 + sin(c.yzx * 3 + s.uv.xyx)); }
    let all = vec4f(c, 1) + leaf_here;
    return Four(all, all.yzwx, all.zwxy, all.wxyz);
}
@fragment fn whole(s: Seen) -> Four { return four(s, textureSample(leaf, smooth_leaf, s.uv * 40)); }
// The same work in a pipeline of its own.
@fragment fn whole_too(s: Seen) -> Four { return four(s, textureSample(leaf, smooth_leaf, s.uv * 41)); }
@fragment fn holes(s: Seen) -> Four {
    let t = textureSample(leaf, smooth_leaf, s.uv * 40);
    if (t.a < scene.cut) { discard; }
    return four(s, t);
}
// The holes alone, for a pass that draws nothing but depth.
@fragment fn only_holes(s: Seen) { if (textureSample(leaf, smooth_leaf, s.uv * 40).a < scene.cut) { discard; } }
