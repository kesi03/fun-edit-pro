using System;

// NetWasm prototype (conceptual): compile C# to standalone Wasm with NetWasm.
// NetWasm: https://www.netwasm.com/
// This file shows the intended DSP shape; actual export/ABI wiring depends on
// NetWasm's export model and a Fun Edit Pro host adapter.

public static class GainPlugin
{
    // Intended scalar prototype ABI: fun_process_sample(sample, gainDb)
    public static float ProcessSample(float sample, float gainDb)
    {
        float g = MathF.Pow(10f, gainDb / 20f);
        float x = sample * g;
        if (x > 1f) return 1f;
        if (x < -1f) return -1f;
        return x;
    }
}
