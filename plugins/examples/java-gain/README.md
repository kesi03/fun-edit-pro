# Java Gain Example

## Recommended path (WASM)
Use **[JWebAssembly](https://github.com/i-net-software/JWebAssembly)** to compile Java bytecode to WebAssembly.

Why it fits:
- Compiles Java class files / bytecode to `.wasm` (also supports Kotlin/JVM bytecode).
- Gradle/Maven integration.
- Export/import via annotations (`@Export`, `@Import` from `de.inetsoftware:jwebassembly-api`).

Caveats for Fun Edit Pro plugins:
- JWebAssembly is not a full JVM; native Java APIs need replacements/imports.
- Our current `fun-dsp-v1` ABI expects simple linear-memory float buffer processing (`alloc/process/free` style). JWebAssembly's default memory model/GC options may need an adapter.
- For now, the included `gain.js` is a **fun-js-v1** bridge you can load today.

## Files
- `GainPlugin.java` — DSP logic/reference.
- `gain.js` — JS bridge for current host (`fun-js-v1`).
- `gain.json` — manifest.

## JWebAssembly sketch
```java
import de.inetsoftware.jwebassembly.api.annotation.Export;

public class GainPlugin {
    @Export
    public static void process(/* adapter-defined signature */) {
        // TODO: adapt to Fun Edit Pro WASM ABI
    }
}
```
