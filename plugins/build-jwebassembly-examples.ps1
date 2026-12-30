param(
  [string]$JdkBin = "C:\Program Files\Microsoft\jdk-25.0.5.103-hotspot\bin",
  [string]$Version = "0.4"
)
$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
$tmp = Join-Path $env:TEMP "funedit-jwebassembly"
New-Item -ItemType Directory -Force $tmp | Out-Null
$compiler = Join-Path $tmp "jwebassembly-compiler-$Version.jar"
$api = Join-Path $tmp "jwebassembly-api-$Version.jar"
if (!(Test-Path $compiler)) { Invoke-WebRequest -Uri "https://repo1.maven.org/maven2/de/inetsoftware/jwebassembly-compiler/$Version/jwebassembly-compiler-$Version.jar" -OutFile $compiler }
if (!(Test-Path $api)) { Invoke-WebRequest -Uri "https://repo1.maven.org/maven2/de/inetsoftware/jwebassembly-api/$Version/jwebassembly-api-$Version.jar" -OutFile $api }
$javac = Join-Path $JdkBin "javac.exe"
$java = Join-Path $JdkBin "java.exe"

# build harness
$h = Join-Path $tmp "Build.java"
@'
import de.inetsoftware.jwebassembly.JWebAssembly;
import java.io.File;
public class Build {
  public static void main(String[] args) throws Exception {
    JWebAssembly jw = new JWebAssembly();
    for (String c : args[0].split(";")) jw.addFile(new File(c));
    jw.compileToBinary(new File(args[1]));
    System.out.println("WROTE " + args[1]);
  }
}
'@ | Set-Content -Encoding UTF8 $h
& $javac -classpath "$compiler;$api" -d $tmp $h

# Java example
$javaSrc = Join-Path $root "examples/java-jwebassembly-gain/src/main/java"
$javaOut = Join-Path $tmp "classes-java"
New-Item -ItemType Directory -Force $javaOut | Out-Null
& $javac -classpath $api -d $javaOut (Join-Path $javaSrc "funedit/plugins/GainPlugin.java")
& $java -classpath "$tmp;$compiler;$api" Build (Join-Path $javaOut "funedit/plugins/GainPlugin.class") (Join-Path $root "examples/java-jwebassembly-gain/gain.wasm")

# Kotlin example (requires kotlinc on PATH)
$kotlinc = (Get-Command kotlinc -ErrorAction SilentlyContinue).Source
if ($kotlinc) {
  $ktSrc = Join-Path $root "examples/kotlin-jwebassembly-gain/src/main/kotlin/funedit/plugins/GainPlugin.kt"
  $ktOut = Join-Path $tmp "classes-kt"
  New-Item -ItemType Directory -Force $ktOut | Out-Null
  & $kotlinc $ktSrc -classpath $api -d $ktOut -jvm-target 11
  & $java -classpath "$tmp;$compiler;$api" Build (Join-Path $ktOut "funedit/plugins/GainPlugin.class") (Join-Path $root "examples/kotlin-jwebassembly-gain/gain.wasm")
} else {
  Write-Host "kotlinc not found; skipping Kotlin example"
}
Write-Host "Done."
