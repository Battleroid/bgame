// What a shader gets out of textures, put where the program can read it.
@group(0) @binding(0) var flat_: texture_2d<f32>;
@group(0) @binding(1) var layers: texture_2d_array<f32>;
@group(0) @binding(2) var depth: texture_depth_2d;
@group(0) @binding(3) var mixing: sampler;
@group(0) @binding(4) var comparing: sampler_comparison;
@group(0) @binding(5) var<storage, read_write> out: array<vec4f>;

@compute @workgroup_size(1) fn look() {
  out[0] = textureLoad(flat_, vec2u(0u, 0u), 0);
  out[1] = textureSampleLevel(flat_, mixing, vec2f(0.5, 0.5), 0.0);
  out[2] = textureLoad(layers, vec2u(0u, 0u), 1u, 0);
  out[3] = textureLoad(layers, vec2u(0u, 0u), 0u, 1);
  out[4] = vec4f(textureSampleCompareLevel(depth, comparing, vec2f(0.5, 0.5), 0.25), textureSampleCompareLevel(depth, comparing, vec2f(0.5, 0.5), 0.75), textureLoad(depth, vec2u(0u, 0u), 0), f32(textureNumLayers(layers)));
  out[5] = textureLoad(flat_, vec2u(9u, 9u), 0);
  out[6] = textureSampleLevel(flat_, mixing, vec2f(1.25, 0.25), 0.0);
}
