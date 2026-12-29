// 8 by 8 rays straight down from a height of 10, over the middles of squares of 1. For each: whether it met something, how
// far that was as bits, the number of the place, and its index in the scene.
enable wgpu_ray_query;
@group(0) @binding(0) var world: acceleration_structure;
@group(0) @binding(1) var<storage, read_write> met: array<vec4u>;

@compute @workgroup_size(8, 8)
fn look(@builtin(global_invocation_id) id: vec3u) {
  var q: ray_query;
  rayQueryInitialize(&q, world, RayDesc(0u, 1u, 0.0, 100.0, vec3f(vec2f(id.xy) + 0.5, 10.0), vec3f(0.0, 0.0, -1.0)));
  while (rayQueryProceed(&q)) {}
  let hit = rayQueryGetCommittedIntersection(&q);
  if (hit.kind == RAY_QUERY_INTERSECTION_NONE) { met[id.y * 8u + id.x] = vec4u(0u); return; }
  met[id.y * 8u + id.x] = vec4u(1u, bitcast<u32>(hit.t), hit.instance_custom_data, hit.instance_index);
}
