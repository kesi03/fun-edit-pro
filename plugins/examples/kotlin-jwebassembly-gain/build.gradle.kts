plugins {
    kotlin("jvm") version "2.0.0"
    id("de.inetsoftware.jwebassembly") version "0.4"
}

repositories { mavenCentral() }

dependencies {
    implementation("de.inetsoftware:jwebassembly-api:0.4")
}
