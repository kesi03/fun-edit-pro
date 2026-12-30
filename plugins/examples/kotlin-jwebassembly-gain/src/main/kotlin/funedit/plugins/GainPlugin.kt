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
        val g = kotlin.math.pow(10.0, (gainDb / 20.0).toDouble()).toFloat()
        val x = sample * g
        return when {
            x > 1.0f -> 1.0f
            x < -1.0f -> -1.0f
            else -> x
        }
    }
}
