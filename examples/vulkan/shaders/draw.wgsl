// What this program draws with: a rectangle in one color.
struct Place { rect: vec4f, color: vec4f }
@group(0) @binding(0) var<uniform> place: Place;

// Two triangles over x0, y0 to x1, y1 in clip space, counterclockwise with y up.
@vertex fn rect_vertex(@builtin(vertex_index) i: u32) -> @builtin(position) vec4f {
    var corners = array<vec2f, 6>(vec2f(0, 0), vec2f(1, 0), vec2f(1, 1), vec2f(0, 0), vec2f(1, 1), vec2f(0, 1));
    return vec4f(mix(place.rect.xy, place.rect.zw, corners[i]), 0, 1);
}
@fragment fn color_fragment() -> @location(0) vec4f { return place.color; }
