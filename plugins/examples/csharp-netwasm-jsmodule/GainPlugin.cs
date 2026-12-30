using System;
using System.Runtime.InteropServices.JavaScript;

public static partial class GainPlugin
{
    [JSExport("processSample")]
    public static double ProcessSample(double sample, double gainDb)
    {
        var g = Math.Pow(10.0, gainDb / 20.0);
        var x = sample * g;
        if (x > 1.0) return 1.0;
        if (x < -1.0) return -1.0;
        return x;
    }
}
