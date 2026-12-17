# Removes what install.ps1 wrote. The extension itself is removed in chrome://extensions,
# which also deletes its settings and stored translations.
$ErrorActionPreference = 'Stop'

$hostName = 'com.telegramtranslate.host'
$hostDir = Join-Path (Split-Path -Parent $PSScriptRoot) 'dist\host'
$key = "HKCU:\Software\Google\Chrome\NativeMessagingHosts\$hostName"

if (Test-Path -Path $key) {
    Remove-Item -Path $key
    Write-Host 'Chrome kaydı silindi.'
} else {
    Write-Host 'Chrome kaydı zaten yoktu.'
}
foreach ($name in 'host.bat', "$hostName.json", 'host.log', 'log.on') {
    $file = Join-Path $hostDir $name
    if (Test-Path -LiteralPath $file) { Remove-Item -LiteralPath $file }
}
Write-Host 'Çeviri programı kaldırıldı.' -ForegroundColor Green
Write-Host "Eklentiyi de silmek için chrome://extensions sayfasında Dragoman — Telegram'ı kaldırın; ayarlarınız ve saklanan çeviriler de silinir."
