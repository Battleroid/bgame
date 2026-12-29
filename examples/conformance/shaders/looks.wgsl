// Compute shaders that look at textures, with a sampler and without, and one that writes to what they look at.
@group(0) @binding(0) var picture: texture_2d<f32>;
@group(0) @binding(1) var layers: texture_2d_array<f32>;
@group(0) @binding(2) var how: sampler;
@group(0) @binding(3) var<storage, read_write> seen: array<vec4f>;
@group(0) @binding(4) var into: texture_storage_2d<rgba16float, write>;

// Eight columns: row 1 of the picture as it is, its row 2 through the sampler, and row 2 of layer 2.
@compute @workgroup_size(8) fn look(@builtin(global_invocation_id) id: vec3u) {
    // A whole picture to the right: only a sampler that repeats finds the same there.
    let place = vec2f((f32(id.x) + 0.5) / 8.0 + 1.0, 2.5 / 8.0);
    seen[id.x] = textureLoad(picture, vec2u(id.x, 1u), 0);
    seen[8u + id.x] = textureSampleLevel(picture, how, place, 0.0);
    seen[16u + id.x] = textureSampleLevel(layers, how, place, 2, 0.0);
}
@compute @workgroup_size(8, 8) fn paint(@builtin(global_invocation_id) id: vec3u) {
    textureStore(into, id.xy, vec4f(vec2f(id.xy), 3.0, 4.0));
}
