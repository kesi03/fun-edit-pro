package funedit.plugins;

import de.inetsoftware.jwebassembly.api.annotation.Export;

/**
 * JWebAssembly prototype gain plugin for Fun Edit Pro.
 *
 * Build with Gradle + JWebAssembly plugin (see build.gradle). This exports a
 * scalar-per-sample function that the Fun Edit Pro host can call via the
 * "jvm-scalar-v1" adapter (fun_process_sample / processSample).
 *
 * Note: This is a prototype ABI. For real buffer DSP, use the C-style fun-dsp-v1
 * ABI (Rust/C) or a future JVM buffer adapter.
 */
public class GainPlugin {

    @Export(name = "fun_process_sample")
    public static float processSample(float sample, float gainDb) {
        float g = (float) Math.pow(10.0, gainDb / 20.0);
        float x = sample * g;
        if (x > 1.0f) return 1.0f;
        if (x < -1.0f) return -1.0f;
        return x;
    }
}
