// Compute: each entry point stands for one kind of binding.
struct Add { amount: u32, count: u32, unused_a: u32, unused_b: u32 }
@group(0) @binding(0) var<uniform> add: Add;
@group(0) @binding(1) var<storage, read> from_here: array<u32>;
@group(0) @binding(2) var<storage, read_write> to_here: array<u32>;
@group(1) @binding(0) var picture: texture_storage_2d<rgba8unorm, write>;
@group(1) @binding(1) var pictures: texture_storage_2d_array<r32uint, write>;
@group(2) @binding(0) var small: texture_storage_2d<rgba8unorm, write>;
@group(2) @binding(1) var large: texture_2d<f32>;

@compute @workgroup_size(4) fn sum(@builtin(global_invocation_id) id: vec3u) {
  if (id.x < add.count) { to_here[id.x] = from_here[id.x] + add.amount; }
}
// The very end of a buffer, which gets its own length.
@compute @workgroup_size(1) fn finish() { to_here[arrayLength(&to_here) - 1u] = arrayLength(&to_here); }
@compute @workgroup_size(4) fn grow(@builtin(global_invocation_id) id: vec3u) {
  if (id.x < add.count) { to_here[id.x] = to_here[id.x] * 2u + add.amount; }
}
@compute @workgroup_size(4, 4) fn paint(@builtin(global_invocation_id) id: vec3u) {
  textureStore(picture, id.xy, vec4f(f32(id.x) / 255.0, f32(id.y) / 255.0, 1.0, 1.0));
  textureStore(pictures, id.xy, 0, vec4u(id.x + 10u * id.y));
  textureStore(pictures, id.xy, 1, vec4u(500u + id.x));
}
@compute @workgroup_size(1) fn shrink(@builtin(global_invocation_id) id: vec3u) {
  let p = id.xy * 2u;
  let sum = textureLoad(large, p, 0) + textureLoad(large, p + vec2u(1u, 0u), 0) + textureLoad(large, p + vec2u(0u, 1u), 0) + textureLoad(large, p + vec2u(1u, 1u), 0);
  textureStore(small, id.xy, sum * 0.25);
}
