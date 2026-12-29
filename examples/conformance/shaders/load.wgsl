// Reads single texels.
struct Load { shift: vec2i, layer: i32, level: i32 }
@group(0) @binding(0) var<uniform> load: Load;
@group(0) @binding(1) var picture: texture_2d<f32>;
@group(0) @binding(2) var layers: texture_2d_array<f32>;
@group(0) @binding(3) var numbers: texture_2d<u32>;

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

// How large the shader thinks it is: width and height of `level`, layers, levels.
@fragment fn size_of(@builtin(position) at: vec4f) -> @location(0) vec4f {
    return vec4f(vec2f(textureDimensions(layers, load.level)), f32(textureNumLayers(layers)), f32(textureNumLevels(layers)));
}
