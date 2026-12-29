@group(0) @binding(0) var<storage, read_write> data: array<u32>;
@group(0) @binding(1) var<storage, read> more: array<u32>;
@group(0) @binding(2) var<uniform> many: vec4u;
@group(1) @binding(0) var image: texture_storage_2d<rgba8unorm, write>;
@group(1) @binding(1) var numbers: texture_2d<u32>;

// data = data * 2 + more
@compute @workgroup_size(1) fn double_main(@builtin(global_invocation_id) id: vec3u) {
    if (id.x < many.x) { data[id.x] = data[id.x] * 2 + more[id.x]; }
}
@compute @workgroup_size(1) fn image_main(@builtin(global_invocation_id) id: vec3u) {
    textureStore(image, id.xy, vec4f(f32(id.x) / 255, f32(id.y) / 255, f32(data[0]) / 255, 1));
}
// Whole numbers out of a texture.
@compute @workgroup_size(1) fn numbers_main(@builtin(global_invocation_id) id: vec3u) { data[id.x] = textureLoad(numbers, vec2u(id.x / 4, 0), 0)[id.x % 4]; }
