// D3D12 vertex shader: reads POSITION from a vertex buffer. (This D3D12 runtime rejects
// SV_VertexID + empty input layout, and rejects multi-element/inter-stage inputs — so a
// single-position vertex buffer with a hardcoded fragment color is the proven-working path.)
float4 main(float3 pos : POSITION) : SV_Position {
    return float4(pos, 1.0);
}
