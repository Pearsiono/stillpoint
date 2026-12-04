param(
  [Parameter(Mandatory = $true)]
  [ValidateSet('csr', 'bundle')]
  [string]$Step,

  [string]$Email = '',
  [string]$CommonName = 'STILLPOINT Distribution'
)

$ErrorActionPreference = 'Stop'

$repoRoot = Split-Path -Parent $PSScriptRoot
$workDir = Join-Path $repoRoot 'signing_local'
New-Item -ItemType Directory -Path $workDir -Force | Out-Null

# Locate OpenSSL (prefers Git for Windows bundled OpenSSL)
$openssl = $null
$candidates = @(
  'C:\Program Files\Git\usr\bin\openssl.exe',
  'C:\Program Files (x86)\Git\usr\bin\openssl.exe'
)
foreach ($c in $candidates) {
  if (Test-Path $c) { $openssl = $c; break }
}
if (-not $openssl) {
  $cmd = Get-Command openssl -ErrorAction SilentlyContinue
  if ($cmd) { $openssl = $cmd.Source }
}
if (-not $openssl) {
  Write-Error "OpenSSL not found. Install Git for Windows (includes OpenSSL) and try again."
  exit 1
}

$keyPath = Join-Path $workDir 'apple_dist.key'
$csrPath = Join-Path $workDir 'stillpoint_ios.csr'
$pemPath = Join-Path $workDir 'distribution.pem'
$p12Path = Join-Path $workDir 'apple_dist.p12'
$outTxt  = Join-Path $workDir 'GITHUB_SECRETS.txt'

function New-RandomPassword([int]$len = 24) {
  $chars = 'abcdefghijkmnopqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789'
  $rng = [System.Security.Cryptography.RandomNumberGenerator]::Create()
  $bytes = New-Object byte[] $len
  $rng.GetBytes($bytes)
  -join ($bytes | ForEach-Object { $chars[$_ % $chars.Length] })
}

if ($Step -eq 'csr') {
  if ([string]::IsNullOrWhiteSpace($Email)) {
    $Email = Read-Host 'Enter your Apple Developer email address'
  }
  if (Test-Path $keyPath) {
    $overwrite = Read-Host "Private key already exists in signing_local\. Overwrite it? (y/N)"
    if ($overwrite -notin @('y', 'Y', 'yes', 'YES')) {
      Write-Host "Keeping existing key and CSR." -ForegroundColor Yellow
      Start-Process explorer.exe $workDir
      exit 0
    }
  }

  & $openssl genrsa -out $keyPath 2048
  if ($LASTEXITCODE -ne 0) { throw "Failed to generate RSA key." }

  $subj = "/emailAddress=$Email/CN=$CommonName/C=US"
  & $openssl req -new -key $keyPath -out $csrPath -subj $subj
  if ($LASTEXITCODE -ne 0) { throw "Failed to generate CSR." }

  Write-Host ""
  Write-Host "DONE! Created CSR at:" -ForegroundColor Green
  Write-Host "  $csrPath" -ForegroundColor Cyan
  Write-Host ""
  Write-Host "Next steps:" -ForegroundColor Yellow
  Write-Host "  1. Upload stillpoint_ios.csr in Apple Developer Portal -> Certificates -> '+' -> Apple Distribution."
  Write-Host "  2. Download distribution.cer into:  signing_local\"
  Write-Host "  3. Create an App Store Connect provisioning profile for com.pearsiono.stillpoint and download the .mobileprovision into:  signing_local\"
  Write-Host "  4. Run:  .\scripts\apple-signing-setup.ps1 -Step bundle"
  Start-Process explorer.exe $workDir
  exit 0
}

if ($Step -eq 'bundle') {
  if (-not (Test-Path $keyPath)) {
    Write-Error "Missing $keyPath. Run '.\scripts\apple-signing-setup.ps1 -Step csr' first."
    exit 1
  }

  $cerFile = Get-ChildItem -Path $workDir -Filter '*.cer' | Sort-Object LastWriteTime -Descending | Select-Object -First 1
  if (-not $cerFile) {
    Write-Error "No .cer file found in $workDir. Download your Apple Distribution certificate (.cer) from Apple Developer Portal into signing_local\ first."
    exit 1
  }

  $ppFile = Get-ChildItem -Path $workDir -Filter '*.mobileprovision' | Sort-Object LastWriteTime -Descending | Select-Object -First 1
  if (-not $ppFile) {
    Write-Error "No .mobileprovision file found in $workDir. Download your App Store Connect provisioning profile into signing_local\ first."
    exit 1
  }

  # Convert Apple DER .cer to PEM
  & $openssl x509 -inform DER -in $cerFile.FullName -out $pemPath
  if ($LASTEXITCODE -ne 0) { throw "Failed to convert $($cerFile.Name) to PEM." }

  # Export macOS-compatible PKCS#12 (.p12) using PBE-SHA1-3DES + SHA1 MAC (works cleanly with macOS security import)
  $p12Pass = New-RandomPassword 24
  $keychainPass = New-RandomPassword 24

  & $openssl pkcs12 -export `
    -inkey $keyPath `
    -in $pemPath `
    -out $p12Path `
    -passout "pass:$p12Pass" `
    -certpbe PBE-SHA1-3DES `
    -keypbe PBE-SHA1-3DES `
    -macalg sha1
  if ($LASTEXITCODE -ne 0) { throw "Failed to export .p12 bundle. Make sure $($cerFile.Name) was created from signing_local\stillpoint_ios.csr." }

  $certB64 = [Convert]::ToBase64String([IO.File]::ReadAllBytes($p12Path))
  $ppB64   = [Convert]::ToBase64String([IO.File]::ReadAllBytes($ppFile.FullName))

  $report = @"
=== STILLPOINT GitHub Actions Signing Secrets (DO NOT SHARE OR COMMIT) ===
Add these 4 secrets in GitHub -> Repo Settings -> Secrets and variables -> Actions:

1) APPLE_CERTIFICATE_BASE64
$certB64

2) APPLE_CERTIFICATE_PASSWORD
$p12Pass

3) APPLE_PROVISIONING_PROFILE_BASE64
$ppB64

4) KEYCHAIN_PASSWORD
$keychainPass

---
Remaining 5 secrets to paste directly from App Store Connect & AdMob:
5) APP_STORE_CONNECT_API_KEY_ID      (10-char Key ID, e.g. AB12CD34EF)
6) APP_STORE_CONNECT_ISSUER_ID       (UUID from App Store Connect API page)
7) APP_STORE_CONNECT_PRIVATE_KEY     (full contents of AuthKey_XXXXXXXXXX.p8)
8) ADMOB_IOS_APP_ID                  (ca-app-pub-XXXXXXXXXXXXXXXX~YYYYYYYYYY)
9) ADMOB_REWARDED_UNIT_ID            (ca-app-pub-XXXXXXXXXXXXXXXX/YYYYYYYYYY)
"@

  Set-Content -Path $outTxt -Value $report -Encoding UTF8

  Write-Host ""
  Write-Host "SUCCESS! Packaged $($cerFile.Name) + $($ppFile.Name)." -ForegroundColor Green
  Write-Host "Your 4 ready-to-paste GitHub signing secrets are saved locally (gitignored) at:" -ForegroundColor Yellow
  Write-Host "  $outTxt" -ForegroundColor Cyan
  Write-Host ""
  Write-Host "Keep signing_local\ safe (or delete it after you paste the secrets into GitHub)." -ForegroundColor DarkGray
  Start-Process notepad.exe $outTxt
}
