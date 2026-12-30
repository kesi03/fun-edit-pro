package funedit.plugins

import de.inetsoftware.jwebassembly.api.annotation.Export

/**
 * Kotlin/JVM -> JWebAssembly prototype gain plugin for Fun Edit Pro.
 * Compile Kotlin to JVM bytecode, then compile bytecode to WASM with JWebAssembly.
 */
object GainPlugin {
    @Export(name = "fun_process_sample")
    @JvmStatic
    fun processSample(sample: Float, gainDb: Float): Float {
        // Simple linear gain approximation for JWebAssembly compatibility.
        var g = 1.0f + (gainDb / 6.0f)
        if (g < 0.0f) g = 0.0f
        val x = sample * g
        if (x > 1.0f) return 1.0f
        if (x < -1.0f) return -1.0f
        return x
    }
}
