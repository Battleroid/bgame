// What the tests of bgame_vulkan draw with. Every result can be worked out by hand.
struct Place { rect: vec4f, color: vec4f, depth: f32, layer: u32 }
@group(0) @binding(0) var<uniform> place: Place;

@group(1) @binding(0) var picture: texture_2d<f32>;
@group(1) @binding(1) var through: sampler;
@group(1) @binding(0) var pictures: texture_2d_array<f32>;
@group(1) @binding(0) var depths: texture_depth_2d;
@group(1) @binding(1) var against: sampler_comparison;
@group(1) @binding(0) var<storage, read> colors: array<vec4f>;

struct Shown { @builtin(position) at: vec4f, @location(0) color: vec4f, @location(1) uv: vec2f }

// Two triangles over x0, y0 to x1, y1 in clip space, counterclockwise with y up. `uv` has its zero at the top left.
@vertex fn rect_vertex(@builtin(vertex_index) i: u32) -> Shown {
    var corners = array<vec2f, 6>(vec2f(0, 0), vec2f(1, 0), vec2f(1, 1), vec2f(0, 0), vec2f(1, 1), vec2f(0, 1));
    let c = corners[i];
    return Shown(vec4f(mix(place.rect.xy, place.rect.zw, c), place.depth, 1), place.color, vec2f(c.x, 1 - c.y));
}
// The same with a depth that goes from 0 on the left to 1 on the right.
@vertex fn slope_vertex(@builtin(vertex_index) i: u32) -> Shown {
    var corners = array<vec2f, 6>(vec2f(0, 0), vec2f(1, 0), vec2f(1, 1), vec2f(0, 0), vec2f(1, 1), vec2f(0, 1));
    let c = corners[i];
    return Shown(vec4f(mix(place.rect.xy, place.rect.zw, c), c.x, 1), place.color, vec2f(c.x, 1 - c.y));
}
// A cell of a row of eight, numbered from the left by `instance_index`, in the color of that number.
@vertex fn cell_vertex(@builtin(vertex_index) i: u32, @builtin(instance_index) n: u32) -> Shown {
    var corners = array<vec2f, 6>(vec2f(0, 0), vec2f(1, 0), vec2f(1, 1), vec2f(0, 0), vec2f(1, 1), vec2f(0, 1));
    let c = corners[i];
    return Shown(vec4f((f32(n) + c.x) / 4 - 1, c.y * 2 - 1, 0, 1), colors[n], c);
}
@vertex fn input_vertex(@location(0) at: vec2f, @location(1) color: vec4f, @location(2) offset: vec2f) -> Shown {
    return Shown(vec4f(at + offset, 0, 1), color, at);
}

@fragment fn color_fragment(s: Shown) -> @location(0) vec4f { return s.color; }
@fragment fn picture_fragment(s: Shown) -> @location(0) vec4f { return textureSample(picture, through, s.uv); }
@fragment fn layer_fragment(s: Shown) -> @location(0) vec4f { return textureLoad(pictures, vec2i(0, 0), place.layer, 0); }
@fragment fn depth_fragment(s: Shown) -> @location(0) vec4f { return vec4f(textureLoad(depths, vec2i(s.at.xy), 0), 0, 0, 1); }
@fragment fn compare_fragment(s: Shown) -> @location(0) vec4f { return vec4f(textureSampleCompareLevel(depths, against, s.uv, place.color.x), 0, 0, 1); }

struct Targets { @location(0) a: vec4f, @location(1) b: vec4u, @location(2) c: vec4f }
@fragment fn targets_fragment(s: Shown) -> Targets { return Targets(s.color, vec4u(7, 8, 9, 4000000000), s.color * 2); }
