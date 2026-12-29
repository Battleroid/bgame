// Compute shaders whose results are easy to say.
struct More { add: u32, times: u32 }
@group(0) @binding(0) var<uniform> more: More;
@group(0) @binding(1) var<storage, read> from_: array<u32>;
@group(0) @binding(2) var<storage, read_write> to: array<u32>;
@group(1) @binding(0) var picture: texture_storage_2d<rgba32uint, write>;
@group(1) @binding(1) var pictures: texture_storage_2d_array<rgba8unorm, write>;

@compute @workgroup_size(4) fn count(@builtin(global_invocation_id) at: vec3u) { to[at.x] = from_[at.x] * more.times + more.add; }
@compute @workgroup_size(1) fn store(@builtin(global_invocation_id) at: vec3u) {
  textureStore(picture, at.xy, vec4u(at.xy, more.add, 7u));
  textureStore(pictures, at.xy, at.z, vec4f(f32(at.x) / 255.0, f32(at.y) / 255.0, f32(at.z) / 255.0, 1.0));
}
