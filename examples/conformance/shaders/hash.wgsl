// Chance out of a sine, as many shaders make it: the last bit of each step decides over everything. Built twice, once with
// `noContraction`.
struct Seen { place: f32, wave: f32, hash: f32, thrice: f32 }
@group(0) @binding(0) var<storage, read_write> seen: array<Seen>;

@compute @workgroup_size(64) fn hash(@builtin(global_invocation_id) id: vec3u) {
    let n = f32(id.x);
    let place = n * 12.9898 + 4.1414;
    let wave = sin(place);
    // `fract` is a subtraction, too.
    seen[id.x] = Seen(place, wave, fract(wave * 43758.5453), n * 0.1 * 0.3 * 0.7);
}
