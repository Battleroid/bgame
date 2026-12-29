// D3D12 fragment shader: hardcoded color (this runtime rejects inter-stage inputs; a single
// color is enough to prove the pipeline).
float4 main() : SV_Target {
    return float4(0.85, 0.2, 0.3, 1.0);
}
