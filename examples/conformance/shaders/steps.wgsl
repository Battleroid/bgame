// Compute steps whose order shows in the result.
struct Step { times: u32, plus: u32 }
@group(0) @binding(0) var<uniform> step: Step;
@group(0) @binding(1) var<storage, read_write> data: array<u32>;
@group(0) @binding(2) var<storage, read> from_: array<u32>;

@compute @workgroup_size(4) fn advance(@builtin(global_invocation_id) id: vec3u) {
    data[id.x] = data[id.x] * step.times + step.plus + id.x;
}
@compute @workgroup_size(4) fn pass_on(@builtin(global_invocation_id) id: vec3u) {
    data[id.x] = from_[id.x] * step.times + step.plus;
}

// How long the shader thinks its lists are, and a word of the second one. NVIDIA's OpenGL says 0 for a list that is only measured.
@compute @workgroup_size(1) fn lengths() {
    data[0] = arrayLength(&data);
    data[1] = arrayLength(&from_);
    data[2] = from_[0];
}

// Reads `from_` where the uniform says, and behind its end. Writes what it got.
@compute @workgroup_size(4) fn look_past(@builtin(global_invocation_id) id: vec3u) {
    data[id.x] = from_[step.plus + id.x * step.times];
}
// Writes behind the end of `data`.
@compute @workgroup_size(4) fn write_past(@builtin(global_invocation_id) id: vec3u) {
    data[step.plus + id.x * step.times] = 0xDEADu;
}
