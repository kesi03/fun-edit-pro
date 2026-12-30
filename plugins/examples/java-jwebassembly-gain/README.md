# Java Gain (JWebAssembly prototype)

Prototype showing the **Java/Kotlin -> WASM** path using [JWebAssembly](https://github.com/i-net-software/JWebAssembly).

## What this demonstrates
- Java source exports `fun_process_sample(sample, gainDb)` via JWebAssembly `@Export`.
- Fun Edit Pro host detects this scalar export and calls it per sample (`fun-jvm-scalar-v1` adapter).

## Build (requires JDK + Gradle)
```bash
gradle build
# or use the JWebAssembly Gradle plugin task configured by your environment
```

The JWebAssembly Gradle plugin: https://github.com/i-net-software/JWebAssembly-Gradle

## Notes / caveats
- This is a **prototype scalar ABI** (simple, but not efficient for big buffers).
- For production DSP, prefer the C-style `fun-dsp-v1` buffer ABI (Rust/C/TinyGo) or a future JVM buffer ABI.
- JWebAssembly compiles JVM bytecode to WASM; it is not a full JVM and native Java APIs need replacements/imports.
- Wasm GC/exception modes (`wasm.use_gc` / `wasm.use_eh`) may affect runtime compatibility; test with your target browser/runtime.

## NetWasm (C# alternative)
For C#/.NET, see [NetWasm](https://www.netwasm.com/) as a separate AOT compiler path. It targets standalone Wasm/WASI components; integrating it with Fun Edit Pro's simple plugin ABI would also need an adapter.
