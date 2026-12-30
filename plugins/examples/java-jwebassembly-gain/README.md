# Java Gain (JWebAssembly prototype)

Prototype showing the **Java/Kotlin -> WASM** path using [JWebAssembly](https://github.com/i-net-software/JWebAssembly).

## What this demonstrates
- Java source exports `fun_process_sample(sample, gainDb)` via JWebAssembly `@Export`.
- Fun Edit Pro host detects this scalar export and calls it per sample (`fun-jvm-scalar-v1` adapter).
- A compiled `gain.wasm` is included (built with JWebAssembly compiler 0.4).

## Build (direct compiler, works with modern JDK/Gradle setups)
```powershell
$JWA="path/to/jwebassembly-compiler-0.4.jar;path/to/jwebassembly-api-0.4.jar"
javac -classpath jwebassembly-api-0.4.jar -d out src/main/java/funedit/plugins/GainPlugin.java
java -classpath "out;$JWA" de.inetsoftware.jwebassembly.JWebAssembly ...
```

Practical build (used here): compile class with `javac`, then call `JWebAssembly` API to emit `.wasm`.

```bash
# Download compiler + api jars (0.4) from Maven Central
# javac -classpath jwebassembly-api-0.4.jar -d classes src/main/java/funedit/plugins/GainPlugin.java
# then run a small harness that calls JWebAssembly.addFile(...).compileToBinary(...)
```

## Notes / caveats
- This is a **prototype scalar ABI** (simple, but not efficient for big buffers).
- JWebAssembly 0.4 (latest on Maven Central) is old; avoid unsupported Java stdlib calls (e.g. `Math.pow` may fail). Use simple float ops.
- Gradle plugin **0.5** works with modern Gradle (7.6+ / 9.x). Use `compilerVersion = '0.4'` (latest compiler on Maven Central).
- For production DSP, prefer the C-style `fun-dsp-v1` buffer ABI (Rust/C/TinyGo) or a future JVM buffer ABI.
