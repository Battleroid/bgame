// Reads a texture through a sampler. Where: the pixel's middle times `scale`, plus `shift`.
struct Look { scale: vec2f, shift: vec2f, level: f32, level_step: f32, compare: f32, layer: u32 }
@group(0) @binding(0) var<uniform> look: Look;
@group(0) @binding(1) var picture: texture_2d<f32>;
@group(0) @binding(2) var how: sampler;

@vertex fn cover(@builtin(vertex_index) vertex: u32) -> @builtin(position) vec4f {
    return vec4f(select(-1.0, 3.0, vertex == 1u), select(-1.0, 3.0, vertex == 2u), 0.0, 1.0);
}

@fragment fn at_level(@builtin(position) at: vec4f) -> @location(0) vec4f {
    return textureSampleLevel(picture, how, at.xy * look.scale + look.shift, look.level + floor(at.x) * look.level_step);
}

// The card finds the level by itself.
@fragment fn by_itself(@builtin(position) at: vec4f) -> @location(0) vec4f {
    return textureSample(picture, how, at.xy * look.scale + look.shift);
}

// The same texture through a sampler and without one.
@fragment fn both_ways(@builtin(position) at: vec4f) -> @location(0) vec4f {
    let mixed = textureSampleLevel(picture, how, at.xy * look.scale + look.shift, 0.0);
    let exact = textureLoad(picture, vec2i(at.xy), 0);
    return vec4f(mixed.xy, exact.xy);
}
