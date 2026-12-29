// What a shader hears of its vertex and instance. Every six vertices and every instance are one pixel of a target of
// 16 by 16: the column is the vertex's number by six, the row is the instance's.
struct Seen { @builtin(position) at: vec4f, @location(0) @interpolate(flat) number: vec4u }

fn corner(vertex: u32, column: u32, row: u32) -> vec4f {
    var steps = array(vec2u(0, 1), vec2u(1, 1), vec2u(1, 0), vec2u(0, 1), vec2u(1, 0), vec2u(0, 0));
    let at = vec2f(vec2u(column, row) + steps[vertex % 6]);
    return vec4f(at.x / 8.0 - 1.0, 1.0 - at.y / 8.0, 0.0, 1.0);
}

@vertex fn count(@builtin(vertex_index) vertex: u32, @builtin(instance_index) instance: u32) -> Seen {
    return Seen(corner(vertex, vertex / 6, instance), vec4u(vertex / 6, instance, 7, 1));
}

// `cell` is one for each instance: column, row, and a number to show.
@vertex fn cells(@builtin(vertex_index) vertex: u32, @builtin(instance_index) instance: u32, @location(0) cell: vec4u) -> Seen {
    return Seen(corner(vertex, cell.x, cell.y), vec4u(cell.z, instance, cell.w, 1));
}

@fragment fn tell(seen: Seen) -> @location(0) vec4u { return seen.number; }
