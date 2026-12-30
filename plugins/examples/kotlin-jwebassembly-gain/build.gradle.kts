import de.inetsoftware.jwebassembly.gradle.WasmTask

plugins {
    kotlin("jvm") version "2.0.0"
    id("de.inetsoftware.jwebassembly") version "0.5"
}

repositories { mavenCentral() }

dependencies {
    implementation("de.inetsoftware:jwebassembly-api:0.4")
}

tasks.named<WasmTask>("wasm") {
    compilerVersion.set("0.4")
}
