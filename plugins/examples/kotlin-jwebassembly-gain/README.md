# Kotlin Gain (JWebAssembly prototype)

Prototype showing **Kotlin/JVM bytecode -> WASM** via [JWebAssembly](https://github.com/i-net-software/JWebAssembly).

## Build (requires JDK + Gradle)
Use the Gradle Kotlin/JVM build to produce class files, then run the JWebAssembly Gradle task/plugin to emit `.wasm`.

## Host ABI
Exports:
- `fun_process_sample(sample: f32, gainDb: f32) -> f32`

The web host detects this and uses the `fun-jvm-scalar-v1` adapter (per-sample call). For real DSP, prefer buffer ABI.
