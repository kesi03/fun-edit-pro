package funedit.plugins;

import de.inetsoftware.jwebassembly.api.annotation.Export;

/**
 * JWebAssembly prototype gain plugin for Fun Edit Pro.
 *
 * Build with JWebAssembly compiler (0.4) directly, or via Gradle plugin.
 * Exports a scalar-per-sample function that the Fun Edit Pro host can call via
 * the "fun-jvm-scalar-v1" adapter.
 */
public class GainPlugin {

    @Export(name = "fun_process_sample")
    public static float processSample(float sample, float gainDb) {
        // Simple linear gain approximation for JWebAssembly compatibility (no Math.pow dependency).
        // gainDb=0 => 1.0, +6 => ~2.0, -6 => ~0.5
        float g = 1.0f + (gainDb / 6.0f);
        if (g < 0.0f) g = 0.0f;
        float x = sample * g;
        if (x > 1.0f) return 1.0f;
        if (x < -1.0f) return -1.0f;
        return x;
    }
}
