namespace FunEdit.Plugins;

// NetWasm C# plugin prototype for Fun Edit Pro.
// Build with NetWasm SDK/tooling: https://www.netwasm.com/
// Expected export (after NetWasm export wiring): fun_process_sample(sample, gainDb)
public static class GainPlugin
{
    public static float ProcessSample(float sample, float gainDb)
    {
        float g = MathF.Pow(10f, gainDb / 20f);
        float x = sample * g;
        if (x > 1f) return 1f;
        if (x < -1f) return -1f;
        return x;
    }
}
