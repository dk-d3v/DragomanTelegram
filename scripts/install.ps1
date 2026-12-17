# Registers the native host for the current Windows user (ADR-0002).
# Run "npm run build" first. Running this script again is safe.
$ErrorActionPreference = 'Stop'

$hostName = 'com.telegramtranslate.host'
$root = Split-Path -Parent $PSScriptRoot
$hostDir = Join-Path $root 'dist\host'
$extensionManifest = Join-Path $root 'dist\extension\manifest.json'
$hostScript = Join-Path $hostDir 'host.mjs'

function Stop-Install([string]$message) {
    Write-Host "Kurulum yapılmadı: $message" -ForegroundColor Red
    exit 1
}

$node = (Get-Command node.exe -ErrorAction SilentlyContinue | Select-Object -First 1).Source
if (-not $node) { Stop-Install 'Node.js bulunamadı. https://nodejs.org adresinden kurup yeni bir terminal açın.' }
$nodeVersion = & $node --version
if ([int]($nodeVersion -replace '^v(\d+)\..*$', '$1') -lt 22) { Stop-Install "Node.js $nodeVersion çok eski. 22 ya da daha yeni bir sürüm kurun." }

foreach ($file in $hostScript, $extensionManifest) {
    if (-not (Test-Path -LiteralPath $file)) { Stop-Install "$file yok. Önce proje klasöründe 'npm run build' komutunu çalıştırın." }
}

$extensionId = & $node (Join-Path $PSScriptRoot 'extension-id.mjs') $extensionManifest
if ($LASTEXITCODE -ne 0) { Stop-Install 'Eklentinin kimliği okunamadı.' }

# Chrome on Windows starts a .bat or .exe, not a Node.js script.
$launcher = Join-Path $hostDir 'host.bat'
# Chrome starts the batch file without a console, so cmd reads it in the system's OEM code page,
# which can differ from the one of the user's formats.
$oem = [Text.Encoding]::GetEncoding([int](Get-ItemProperty 'HKLM:\SYSTEM\CurrentControlSet\Control\Nls\CodePage').OEMCP)
[IO.File]::WriteAllText($launcher, "@echo off`r`n`"$node`" `"%~dp0host.mjs`"`r`n", $oem)

$hostManifest = Join-Path $hostDir "$hostName.json"
$json = [ordered]@{
    name            = $hostName
    description     = 'Telegram Translate native host'
    path            = $launcher
    type            = 'stdio'
    allowed_origins = @("chrome-extension://$extensionId/")
} | ConvertTo-Json
[IO.File]::WriteAllText($hostManifest, $json, (New-Object Text.UTF8Encoding $false))

Write-Host 'Çeviri programı deneniyor...'
$answer = & $node (Join-Path $PSScriptRoot 'test-launcher.mjs') $launcher
if ($LASTEXITCODE -ne 0) { Stop-Install 'Çeviri programı cevap vermedi.' }
$status = $answer | ConvertFrom-Json
if (-not $status.claudeVersion) { Stop-Install 'Claude Code (claude.exe) bulunamadı. Kurup bu betiği yeniden çalıştırın.' }

$key = "HKCU:\Software\Google\Chrome\NativeMessagingHosts\$hostName"
New-Item -Path $key -Force | Out-Null
Set-Item -Path $key -Value $hostManifest

Write-Host "Kuruldu. Claude Code $($status.claudeVersion), Node.js $nodeVersion, eklenti kimliği $extensionId." -ForegroundColor Green
if (-not $status.loggedIn) {
    Write-Host "Claude Code'da oturum açık değil. Terminalde 'claude' komutunu çalıştırıp oturum açın; o zamana kadar çeviri yapılamaz." -ForegroundColor Yellow
}
