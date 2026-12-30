# Java Gain (JWebAssembly prototype)

Prototype showing the **Java -> WASM** path using [JWebAssembly](https://github.com/i-net-software/JWebAssembly) + the Gradle plugin.

## What this demonstrates
- Java source exports `fun_process_sample(sample, gainDb)` via JWebAssembly `@Export`.
- Fun Edit Pro host detects this scalar export and calls it per sample (`fun-jvm-scalar-v1` adapter).
- A compiled `gain.wasm` is included (built with JWebAssembly compiler 0.4).

## Build (Gradle)
```bash
gradle wasm
# or
gradle build
```

Uses `de.inetsoftware.jwebassembly` Gradle plugin **0.5** (compatible with modern Gradle 9.x) and compiler `0.4`.

## Notes / caveats
- This is a **prototype scalar ABI** (simple, but not efficient for big buffers).
- JWebAssembly 0.4 (latest compiler on Maven Central) is old; avoid unsupported Java stdlib calls (e.g. `Math.pow` may fail). Use simple float ops.
- For production DSP, prefer the C-style `fun-dsp-v1` buffer ABI (Rust/C/TinyGo) or a future JVM buffer ABI.
