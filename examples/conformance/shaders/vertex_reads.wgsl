// A vertex shader that reads a storage buffer, a uniform buffer and a texture.
@group(0) @binding(0) var<storage, read> numbers: array<vec4f>;
@group(0) @binding(1) var<uniform> plus: vec4f;
@group(0) @binding(2) var picture: texture_2d<f32>;

struct Seen { @builtin(position) at: vec4f, @location(0) @interpolate(flat) color: vec4f }

// Instance `n` is column `n` of four.
@vertex fn column(@builtin(vertex_index) vertex: u32, @builtin(instance_index) instance: u32) -> Seen {
    let right = vertex == 1u || vertex == 2u || vertex == 4u;
    let up = vertex >= 2u && vertex != 3u;
    let x = f32(instance + select(0u, 1u, right)) / 2.0 - 1.0;
    let color = numbers[instance] + plus + textureLoad(picture, vec2i(i32(instance), 0), 0);
    return Seen(vec4f(x, select(-1.0, 1.0, up), 0.0, 1.0), color);
}
@fragment fn tell(seen: Seen) -> @location(0) vec4f { return seen.color; }
