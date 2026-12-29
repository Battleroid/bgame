// Writes to a storage texture of each format: column, row and more, in numbers that every format can hold.
@group(0) @binding(0) var bytes: texture_storage_2d<rgba8unorm, write>;
@group(0) @binding(0) var halves: texture_storage_2d<rgba16float, write>;
@group(0) @binding(0) var single: texture_storage_2d<r32float, write>;
@group(0) @binding(0) var floats: texture_storage_2d<rgba32float, write>;
@group(0) @binding(0) var number: texture_storage_2d<r32uint, write>;
@group(0) @binding(0) var numbers: texture_storage_2d<rgba32uint, write>;
@group(0) @binding(0) var layers: texture_storage_2d_array<rgba8unorm, write>;

fn color(id: vec3u) -> vec4f { return vec4f(f32(id.x) / 255.0, f32(id.y) / 255.0, 1.0, 0.0); }

@compute @workgroup_size(4, 4) fn to_unorm(@builtin(global_invocation_id) id: vec3u) { textureStore(bytes, id.xy, color(id)); }
@compute @workgroup_size(4, 4) fn to_halves(@builtin(global_invocation_id) id: vec3u) { textureStore(halves, id.xy, vec4f(vec2f(id.xy), -0.5, 1024.0)); }
@compute @workgroup_size(4, 4) fn to_single(@builtin(global_invocation_id) id: vec3u) { textureStore(single, id.xy, vec4f(f32(id.x) + 100.0 * f32(id.y))); }
@compute @workgroup_size(4, 4) fn to_floats(@builtin(global_invocation_id) id: vec3u) { textureStore(floats, id.xy, vec4f(vec2f(id.xy), -0.125, 1e6)); }
@compute @workgroup_size(4, 4) fn to_number(@builtin(global_invocation_id) id: vec3u) { textureStore(number, id.xy, vec4u(id.x + 100u * id.y)); }
@compute @workgroup_size(4, 4) fn to_numbers(@builtin(global_invocation_id) id: vec3u) { textureStore(numbers, id.xy, vec4u(id.xy, 4000000000u, 7u)); }
@compute @workgroup_size(4, 4) fn to_layers(@builtin(global_invocation_id) id: vec3u) { textureStore(layers, id.xy, id.z, vec4f(f32(id.x) / 255.0, f32(id.y) / 255.0, f32(id.z) / 255.0, 1.0)); }
