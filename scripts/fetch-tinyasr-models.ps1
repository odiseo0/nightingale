# Downloads and verifies the official Spanish TinyASR artifacts from Hugging Face
# for factory bundling (`tauri build --config src-tauri/tauri.bundle.tinyasr.conf.json`).
$ErrorActionPreference = "Stop"
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12

$Artifacts = @(
    @{
        Name = "en-es-it-pt.tzf.gz"
        Extracted = "en-es-it-pt.tzf"
        Url = "https://huggingface.co/TelegramMessenger/TinyASR/resolve/main/models/en-es-it-pt.tzf.gz"
        ExpectedSize = 32201841
        ExpectedSha256 = "7f2dcfcf16abd076769291aff538afa48ae08697c1ec69b90c7b9896f28b2e20"
        MaxExtractedBytes = 134217728
    },
    @{
        Name = "silero_vad.onnx.gz"
        Extracted = "silero_vad.onnx"
        Url = "https://huggingface.co/TelegramMessenger/TinyASR/resolve/main/models/silero_vad.onnx.gz"
        ExpectedSize = 1936861
        ExpectedSha256 = "4f4fd094f7d05a852d037c5c190c91fd2c0b87047f4f788da63ad7322e7fbc13"
        MaxExtractedBytes = 16777216
    }
)

$RepoRoot = Resolve-Path (Join-Path $PSScriptRoot "..")
$TargetDir = Join-Path $RepoRoot "src-tauri\resources\voice\tinyasr"
$TempDir = Join-Path ([System.IO.Path]::GetTempPath()) ("nightingale-tinyasr-" + [Guid]::NewGuid().ToString("N"))

function Expand-GzipBounded {
    param(
        [string]$SourcePath,
        [string]$DestPath,
        [long]$MaxBytes
    )
    $inStream = [System.IO.File]::OpenRead($SourcePath)
    $gzStream = $null
    $outStream = $null
    try {
        $gzStream = New-Object System.IO.Compression.GZipStream($inStream, [System.IO.Compression.CompressionMode]::Decompress)
        $outStream = [System.IO.File]::Create($DestPath)
        $buffer = New-Object byte[] 65536
        [long]$total = 0
        while (($read = $gzStream.Read($buffer, 0, $buffer.Length)) -gt 0) {
            $total += $read
            if ($total -gt $MaxBytes) {
                throw "El archivo descomprimido $DestPath supera el limite de seguridad ($MaxBytes bytes)."
            }
            $outStream.Write($buffer, 0, $read)
        }
        if ($total -eq 0) {
            throw "El archivo descomprimido $DestPath quedo vacio."
        }
    }
    finally {
        if ($outStream) { $outStream.Dispose() }
        if ($gzStream) { $gzStream.Dispose() }
        if ($inStream) { $inStream.Dispose() }
    }
}

try {
    New-Item -ItemType Directory -Path $TempDir -Force | Out-Null
    New-Item -ItemType Directory -Path $TargetDir -Force | Out-Null

    foreach ($art in $Artifacts) {
        $gzPath = Join-Path $TempDir $art.Name
        $extractedPath = Join-Path $TempDir $art.Extracted

        Write-Host "Descargando $($art.Name) desde Hugging Face (TelegramMessenger/TinyASR)..."
        Invoke-WebRequest -Uri $art.Url -OutFile $gzPath -UseBasicParsing

        $actualSize = (Get-Item $gzPath).Length
        if ($actualSize -ne $art.ExpectedSize) {
            throw "Tamano inesperado para $($art.Name): esperado $($art.ExpectedSize), obtenido $actualSize"
        }

        $actualHash = (Get-FileHash -Path $gzPath -Algorithm SHA256).Hash.ToLowerInvariant()
        if ($actualHash -ne $art.ExpectedSha256) {
            throw "SHA-256 invalido para $($art.Name): esperado $($art.ExpectedSha256), obtenido $actualHash"
        }

        Expand-GzipBounded -SourcePath $gzPath -DestPath $extractedPath -MaxBytes $art.MaxExtractedBytes
    }

    $StageDir = Join-Path (Split-Path -Parent $TargetDir) ("tinyasr.staging-" + [Guid]::NewGuid().ToString("N"))
    $BackupDir = Join-Path (Split-Path -Parent $TargetDir) ("tinyasr.old-" + [Guid]::NewGuid().ToString("N"))
    New-Item -ItemType Directory -Path $StageDir -Force | Out-Null
    try {
        foreach ($art in $Artifacts) {
            Copy-Item -Path (Join-Path $TempDir $art.Extracted) -Destination (Join-Path $StageDir $art.Extracted) -Force
        }
        $HadOld = Test-Path $TargetDir
        if ($HadOld) {
            Move-Item -Path $TargetDir -Destination $BackupDir -Force
        }
        try {
            Move-Item -Path $StageDir -Destination $TargetDir -Force
        }
        catch {
            if ($HadOld -and (Test-Path $BackupDir)) {
                Move-Item -Path $BackupDir -Destination $TargetDir -Force
            }
            throw
        }
        if ($HadOld -and (Test-Path $BackupDir)) {
            Remove-Item -Path $BackupDir -Recurse -Force -ErrorAction SilentlyContinue
        }
    }
    finally {
        if (Test-Path $StageDir) {
            Remove-Item -Path $StageDir -Recurse -Force -ErrorAction SilentlyContinue
        }
    }

    Write-Host "Modelos TinyASR listos en $TargetDir"
}
finally {
    if (Test-Path $TempDir) {
        Remove-Item -Path $TempDir -Recurse -Force -ErrorAction SilentlyContinue
    }
}
