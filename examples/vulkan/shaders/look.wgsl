enable wgpu_ray_query;

@group(0) @binding(0) var world: acceleration_structure;
@group(0) @binding(1) var<storage, read_write> met: array<u32>;

// How far it is from 0, 0, 0 along z, and the number of what is there.
@compute @workgroup_size(1) fn look_main() {
    var q: ray_query;
    rayQueryInitialize(&q, world, RayDesc(0u, 0xFFu, 0.0, 100000.0, vec3f(0.0), vec3f(0.0, 0.0, 1.0)));
    while (rayQueryProceed(&q)) {}
    let hit = rayQueryGetCommittedIntersection(&q);
    met[0] = select(0u, u32(hit.t + 0.5), hit.kind == RAY_QUERY_INTERSECTION_TRIANGLE);
    met[1] = hit.instance_custom_data;
}
