// Reads a depth texture: as it is, and compared with a number.
struct Look { scale: vec2f, shift: vec2f, level: f32, level_step: f32, compare: f32, layer: u32 }
@group(0) @binding(0) var<uniform> look: Look;
@group(0) @binding(1) var depth: texture_depth_2d;
@group(0) @binding(2) var how: sampler_comparison;
@group(0) @binding(3) var layers: texture_depth_2d_array;

@vertex fn cover(@builtin(vertex_index) vertex: u32) -> @builtin(position) vec4f {
    return vec4f(select(-1.0, 3.0, vertex == 1u), select(-1.0, 3.0, vertex == 2u), 0.0, 1.0);
}

@fragment fn plain(@builtin(position) at: vec4f) -> @location(0) vec4f {
    return vec4f(textureLoad(depth, vec2i(at.xy), 0), 0.0, 0.0, 1.0);
}
@fragment fn compared(@builtin(position) at: vec4f) -> @location(0) vec4f {
    return vec4f(textureSampleCompareLevel(depth, how, at.xy * look.scale + look.shift, look.compare), 0.0, 0.0, 1.0);
}
@fragment fn both_ways(@builtin(position) at: vec4f) -> @location(0) vec4f {
    let shadow = textureSampleCompareLevel(depth, how, at.xy * look.scale + look.shift, look.compare);
    return vec4f(shadow, textureLoad(depth, vec2i(at.xy), 0), 0.0, 1.0);
}
@fragment fn layered(@builtin(position) at: vec4f) -> @location(0) vec4f {
    return vec4f(textureSampleCompareLevel(layers, how, at.xy * look.scale + look.shift, look.layer, look.compare), 0.0, 0.0, 1.0);
}
