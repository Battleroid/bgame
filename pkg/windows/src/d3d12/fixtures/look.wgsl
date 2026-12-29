// Textures: a flat one through a sampler, a list by number, a depth that is compared and read.
@group(0) @binding(0) var flat_one: texture_2d<f32>;
@group(0) @binding(1) var soft: sampler;
@group(0) @binding(2) var many: texture_2d_array<f32>;
@group(0) @binding(3) var hard: sampler;
@group(0) @binding(4) var shade: texture_depth_2d;
@group(0) @binding(5) var against: sampler_comparison;

@vertex fn whole(@builtin(vertex_index) i: u32) -> @builtin(position) vec4f {
  return vec4f(f32(i & 1u) * 4.0 - 1.0, f32(i >> 1u) * 4.0 - 1.0, 0.0, 1.0);
}
@fragment fn read(@builtin(position) p: vec4f) -> @location(0) vec4f {
  let half = textureSampleLevel(flat_one, soft, vec2f(0.5, 0.5), 0.0).r;
  let layer = textureSampleLevel(many, hard, vec2f(0.1, 0.1), 2, 1.0).g;
  let lit = textureSampleCompareLevel(shade, against, vec2f(0.5, 0.5), 0.5);
  let depth = textureLoad(shade, vec2i(0, 0), 0);
  return vec4f(half, layer, lit, depth);
}
@fragment fn copy(@builtin(position) p: vec4f) -> @location(0) vec4f { return textureLoad(flat_one, vec2i(p.xy), 0); }
