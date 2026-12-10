$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$manifest = Join-Path $root 'Cargo.toml'
$release = Join-Path $root 'target\release\kadr.exe'
$destination = Join-Path $root 'Kadr.exe'

function Close-Kadr([string] $Executable) {
    $instances = Get-Process -Name Kadr -ErrorAction SilentlyContinue |
        Where-Object { $_.Path -eq $Executable }
    foreach ($instance in $instances) {
        if ($instance.HasExited) { continue }
        $null = $instance.CloseMainWindow()
        if (-not $instance.WaitForExit(5000)) {
            Stop-Process -InputObject $instance -Force
            $instance.WaitForExit()
        }
    }
}

Close-Kadr $release
cargo build --manifest-path $manifest --release --locked --target-dir (Join-Path $root 'target') -q
if ($LASTEXITCODE -ne 0) { throw "Cargo build failed with exit code $LASTEXITCODE" }

$manifestVersion = (Select-String -LiteralPath $manifest -Pattern '^version = "([^"]+)"').Matches.Groups[1].Value
$builtVersion = [System.Diagnostics.FileVersionInfo]::GetVersionInfo($release)
$resourceVersion = "$($builtVersion.FileMajorPart).$($builtVersion.FileMinorPart).$($builtVersion.FileBuildPart)"
if ($resourceVersion -ne $manifestVersion) {
    throw "Executable version $resourceVersion does not match Cargo version $manifestVersion"
}

$staging = Join-Path $root ('.Kadr-' + [Guid]::NewGuid().ToString('N') + '.tmp')
$backup = "$staging.bak"
try {
    Copy-Item -LiteralPath $release -Destination $staging
    $expectedHash = (Get-FileHash -LiteralPath $release).Hash
    if ((Get-FileHash -LiteralPath $staging).Hash -ne $expectedHash) {
        throw 'Staged executable does not match the release build'
    }

    Close-Kadr $destination
    if ([IO.File]::Exists($destination)) {
        [IO.File]::Replace($staging, $destination, $backup)
    } else {
        [IO.File]::Move($staging, $destination)
    }

    if ((Get-FileHash -LiteralPath $destination).Hash -ne $expectedHash) {
        throw 'Published executable does not match the release build'
    }
    if ([IO.File]::Exists($backup)) { Remove-Item -LiteralPath $backup }
    Write-Output $destination
} finally {
    if ([IO.File]::Exists($staging)) { Remove-Item -LiteralPath $staging }
}
