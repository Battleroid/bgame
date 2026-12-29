// Reads single texels.
struct Load { shift: vec2i, layer: i32, level: i32 }
@group(0) @binding(0) var<uniform> load: Load;
@group(0) @binding(1) var picture: texture_2d<f32>;
@group(0) @binding(2) var layers: texture_2d_array<f32>;
@group(0) @binding(3) var numbers: texture_2d<u32>;
@group(0) @binding(4) var depth: texture_depth_2d;
@group(0) @binding(5) var depths: texture_depth_2d_array;

@vertex fn cover(@builtin(vertex_index) vertex: u32) -> @builtin(position) vec4f {
    return vec4f(select(-1.0, 3.0, vertex == 1u), select(-1.0, 3.0, vertex == 2u), 0.0, 1.0);
}

@fragment fn flat_one(@builtin(position) at: vec4f) -> @location(0) vec4f {
    return textureLoad(picture, vec2i(at.xy) + load.shift, load.level);
}
@fragment fn layered(@builtin(position) at: vec4f) -> @location(0) vec4f {
    return textureLoad(layers, vec2i(at.xy) + load.shift, load.layer, load.level);
}
@fragment fn whole(@builtin(position) at: vec4f) -> @location(0) vec4u {
    return textureLoad(numbers, vec2i(at.xy) + load.shift, load.level);
}
// The same places as numbers without a sign: left of the texture is far to the right.
@fragment fn flat_far(@builtin(position) at: vec4f) -> @location(0) vec4f {
    return textureLoad(picture, vec2u(vec2i(at.xy) + load.shift), u32(load.level));
}
@fragment fn layered_far(@builtin(position) at: vec4f) -> @location(0) vec4f {
    return textureLoad(layers, vec2u(vec2i(at.xy) + load.shift), u32(load.layer), u32(load.level));
}
// The first mip, which every texture has.
@fragment fn first_one(@builtin(position) at: vec4f) -> @location(0) vec4f {
    return textureLoad(picture, vec2i(at.xy) + load.shift, 0);
}
@fragment fn first_layered(@builtin(position) at: vec4f) -> @location(0) vec4f {
    return textureLoad(layers, vec2i(at.xy) + load.shift, load.layer, 0);
}
@fragment fn first_whole(@builtin(position) at: vec4f) -> @location(0) vec4u {
    return textureLoad(numbers, vec2i(at.xy) + load.shift, 0);
}
// Without the alpha, for a format that has none.
@fragment fn flat_colors(@builtin(position) at: vec4f) -> @location(0) vec4f {
    return vec4f(textureLoad(picture, vec2i(at.xy) + load.shift, load.level).rgb, 0.0);
}
@fragment fn first_colors(@builtin(position) at: vec4f) -> @location(0) vec4f {
    return vec4f(textureLoad(picture, vec2i(at.xy) + load.shift, 0).rgb, 0.0);
}
@fragment fn whole_colors(@builtin(position) at: vec4f) -> @location(0) vec4u {
    return vec4u(textureLoad(numbers, vec2i(at.xy) + load.shift, load.level).rgb, 0u);
}
@fragment fn first_whole_colors(@builtin(position) at: vec4f) -> @location(0) vec4u {
    return vec4u(textureLoad(numbers, vec2i(at.xy) + load.shift, 0).rgb, 0u);
}
@fragment fn deep(@builtin(position) at: vec4f) -> @location(0) vec4f {
    return vec4f(textureLoad(depth, vec2i(at.xy) + load.shift, load.level), 0.0, 0.0, 1.0);
}
@fragment fn first_deep(@builtin(position) at: vec4f) -> @location(0) vec4f {
    return vec4f(textureLoad(depth, vec2i(at.xy) + load.shift, 0), 0.0, 0.0, 1.0);
}
@fragment fn deep_layered(@builtin(position) at: vec4f) -> @location(0) vec4f {
    return vec4f(textureLoad(depths, vec2i(at.xy) + load.shift, load.layer, load.level), 0.0, 0.0, 1.0);
}

// How large the shader thinks it is: width and height of `level`, layers, levels.
@fragment fn size_of(@builtin(position) at: vec4f) -> @location(0) vec4f {
    return vec4f(vec2f(textureDimensions(layers, load.level)), f32(textureNumLayers(layers)), f32(textureNumLevels(layers)));
}
