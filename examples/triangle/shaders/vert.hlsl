// Fullscreen triangle generated from SV_VertexID: no vertex buffer, no descriptors.
struct VSOut {
    float4 pos : SV_Position;
    float3 color : COLOR0;
};

VSOut main(uint vid : SV_VertexID) {
    VSOut o;
    float2 pos[3] = { float2(0.0, -0.7), float2(0.7, 0.7), float2(-0.7, 0.7) };
    float3 col[3] = { float3(1.0, 0.2, 0.2), float3(0.2, 1.0, 0.2), float3(0.2, 0.4, 1.0) };
    o.pos = float4(pos[vid], 0.0, 1.0);
    o.color = col[vid];
    return o;
}
