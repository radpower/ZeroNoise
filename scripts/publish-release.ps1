param(
    [Parameter(Mandatory = $true)]
    [string]$Version,
    [string]$Notes = "Melhorias de performance, correções e otimizações ZeroNoise."
)

$ErrorActionPreference = "Stop"

$keyPath = Join-Path $env:USERPROFILE ".tauri\zeronoise.key"
if (-not (Test-Path $keyPath)) {
    throw "Chave privada do updater não encontrada em $keyPath"
}

$env:PATH = "$env:USERPROFILE\.cargo\bin;$env:PATH"
$env:TAURI_SIGNING_PRIVATE_KEY = (Get-Content $keyPath -Raw).Trim()
$env:TAURI_SIGNING_PRIVATE_KEY_PASSWORD = ""

Write-Host "A compilar ZeroNoise v$Version assinado (--release + LTO)..." -ForegroundColor Cyan
npm.cmd run tauri build
if ($LASTEXITCODE -ne 0) { throw "Falha no tauri build." }

$nsisDir = "src-tauri\target\release\bundle\nsis"
$installerName = "ZeroNoise_${Version}_x64-setup.exe"
$installerPath = Join-Path $nsisDir $installerName
$sigPath = "$installerPath.sig"
$latestJsonPath = Join-Path $nsisDir "latest.json"

if (-not (Test-Path $installerPath) -or -not (Test-Path $sigPath)) {
    throw "Instalador ou ficheiro .sig não encontrados em $nsisDir"
}

$signature = (Get-Content $sigPath -Raw).Trim()
$pubDate = (Get-Date).ToUniversalTime().ToString("yyyy-MM-ddTHH:mm:ssZ")
$tag = "v$Version"
$downloadUrl = "https://github.com/radpower/ZeroNoise/releases/download/$tag/$installerName"

$platformEntry = [ordered]@{
    signature = $signature
    url       = $downloadUrl
}

$manifest = [ordered]@{
    version   = $Version
    notes     = $Notes
    pub_date  = $pubDate
    platforms = [ordered]@{
        "windows-x86_64"      = $platformEntry
        "windows-x86_64-nsis" = $platformEntry
    }
}

$jsonContent = $manifest | ConvertTo-Json -Depth 5
[System.IO.File]::WriteAllText(
    (Resolve-Path -Path $nsisDir).Path + "\latest.json",
    $jsonContent,
    [System.Text.UTF8Encoding]::new($false)
)

Write-Host "A publicar Release $tag no GitHub..." -ForegroundColor Green
gh release create $tag $installerPath $sigPath $latestJsonPath `
    --title "ZeroNoise $tag" `
    --notes $Notes

Write-Host "Release $tag publicada! A app instalada irá detetar a atualização automaticamente." -ForegroundColor Green
