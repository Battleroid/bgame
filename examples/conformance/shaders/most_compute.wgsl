// As much as one compute shader may write: 4 of its 8 storage buffers and 4 storage textures.
@group(0) @binding(0) var<storage, read> r_a: array<u32>;
@group(0) @binding(1) var<storage, read> r_b: array<u32>;
@group(0) @binding(2) var<storage, read> r_c: array<u32>;
@group(0) @binding(3) var<storage, read> r_d: array<u32>;
@group(0) @binding(4) var<storage, read_write> w_a: array<u32>;
@group(0) @binding(5) var<storage, read_write> w_b: array<u32>;
@group(0) @binding(6) var<storage, read_write> w_c: array<u32>;
@group(0) @binding(7) var<storage, read_write> w_d: array<u32>;
@group(1) @binding(0) var x_a: texture_storage_2d<r32uint, write>;
@group(1) @binding(1) var x_b: texture_storage_2d<r32uint, write>;
@group(1) @binding(2) var x_c: texture_storage_2d<r32uint, write>;
@group(1) @binding(3) var x_d: texture_storage_2d<r32uint, write>;

@compute @workgroup_size(4) fn all_at_once(@builtin(global_invocation_id) id: vec3u) {
    w_a[id.x] = r_a[id.x] + 1u;
    textureStore(x_a, vec2u(id.x, 0u), vec4u(r_a[id.x] * 2u));
    w_b[id.x] = r_b[id.x] + 2u;
    textureStore(x_b, vec2u(id.x, 0u), vec4u(r_b[id.x] * 3u));
    w_c[id.x] = r_c[id.x] + 3u;
    textureStore(x_c, vec2u(id.x, 0u), vec4u(r_c[id.x] * 4u));
    w_d[id.x] = r_d[id.x] + 4u;
    textureStore(x_d, vec2u(id.x, 0u), vec4u(r_d[id.x] * 5u));
}
