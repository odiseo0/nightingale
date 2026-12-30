# Downloads and verifies the official Windows x64 whisper.cpp CLI sidecar (b5907)
# for distribution builds (`tauri build --config src-tauri/tauri.bundle.whisper.conf.json`).
$ErrorActionPreference = "Stop"
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12

$ExpectedUrl = "https://github.com/ggml-org/whisper.cpp/releases/download/b5907/whisper-bin-x64.zip"
$ExpectedSha256 = "ecca07b277d943e9b9f4712856a144b857271a6b333104e511e1988e80db582b"
$ExpectedSize = 9168428

$RepoRoot = Resolve-Path (Join-Path $PSScriptRoot "..")
$BinDir = Join-Path $RepoRoot "src-tauri\binaries"
$TempDir = Join-Path ([System.IO.Path]::GetTempPath()) ("nightingale-whisper-" + [Guid]::NewGuid().ToString("N"))
$ZipPath = Join-Path $TempDir "whisper-bin-x64.zip"
$ExtractDir = Join-Path $TempDir "extracted"

try {
    New-Item -ItemType Directory -Path $TempDir -Force | Out-Null
    New-Item -ItemType Directory -Path $BinDir -Force | Out-Null

    Write-Host "Descargando whisper.cpp b5907 desde origen oficial..."
    Invoke-WebRequest -Uri $ExpectedUrl -OutFile $ZipPath -UseBasicParsing

    $ActualSize = (Get-Item $ZipPath).Length
    if ($ActualSize -ne $ExpectedSize) {
        throw "Tamano inesperado para whisper-bin-x64.zip: esperado $ExpectedSize, obtenido $ActualSize"
    }

    $ActualHash = (Get-FileHash -Path $ZipPath -Algorithm SHA256).Hash.ToLowerInvariant()
    if ($ActualHash -ne $ExpectedSha256) {
        throw "SHA-256 invalido para whisper-bin-x64.zip: esperado $ExpectedSha256, obtenido $ActualHash"
    }

    Expand-Archive -Path $ZipPath -DestinationPath $ExtractDir -Force

    $CliExe = Get-ChildItem -Path $ExtractDir -Recurse -Filter "whisper-cli.exe" | Select-Object -First 1
    if (-not $CliExe) {
        throw "No se encontro whisper-cli.exe dentro del paquete whisper-bin-x64.zip"
    }

    Copy-Item -Path $CliExe.FullName -Destination (Join-Path $BinDir "whisper-cli-x86_64-pc-windows-msvc.exe") -Force

    $Dlls = Get-ChildItem -Path $CliExe.Directory.FullName -Filter "*.dll"
    foreach ($Dll in $Dlls) {
        Copy-Item -Path $Dll.FullName -Destination (Join-Path $BinDir $Dll.Name) -Force
    }

    Write-Host "Sidecar listo en $BinDir ($($Dlls.Count) DLLs copiadas)."
}
finally {
    if (Test-Path $TempDir) {
        Remove-Item -Path $TempDir -Recurse -Force -ErrorAction SilentlyContinue
    }
}
