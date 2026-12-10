param(
    [switch]$SkipPrebuild
)

$ErrorActionPreference = "Stop"

$mobileDir = Resolve-Path (Join-Path $PSScriptRoot "..")
Set-Location $mobileDir

Write-Host "=== SecondLook Standalone Release APK Builder ===" -ForegroundColor Cyan

# 1. Populate ANDROID_HOME and JAVA_HOME if unset
if (-not $env:ANDROID_HOME) {
    $defaultSdk = Join-Path $env:LOCALAPPDATA "Android\Sdk"
    if (Test-Path $defaultSdk) {
        $env:ANDROID_HOME = $defaultSdk
        Write-Host "Set ANDROID_HOME to $defaultSdk" -ForegroundColor DarkGray
    } else {
        throw "ANDROID_HOME is not set and default SDK path was not found at $defaultSdk"
    }
}

if (-not $env:JAVA_HOME) {
    $jdkCandidates = Get-ChildItem (Join-Path $env:LOCALAPPDATA "Programs\Eclipse Adoptium\jdk-*") -ErrorAction SilentlyContinue | Sort-Object Name -Descending
    if ($jdkCandidates) {
        $env:JAVA_HOME = $jdkCandidates[0].FullName
        Write-Host "Set JAVA_HOME to $($env:JAVA_HOME)" -ForegroundColor DarkGray
    }
}

if ($env:JAVA_HOME) {
    $env:PATH = "$($env:JAVA_HOME)\bin;$($env:ANDROID_HOME)\platform-tools;$($env:PATH)"
} else {
    $env:PATH = "$($env:ANDROID_HOME)\platform-tools;$($env:PATH)"
}

# 2. Validate EXPO_PUBLIC_BACKEND_URL from environment or mobile/.env
$backendUrl = $env:EXPO_PUBLIC_BACKEND_URL
$envFile = Join-Path $mobileDir ".env"
if (-not $backendUrl -and (Test-Path $envFile)) {
    foreach ($line in Get-Content $envFile) {
        if ($line -match '^\s*EXPO_PUBLIC_BACKEND_URL\s*=\s*(.+?)\s*$') {
            $backendUrl = $matches[1].Trim('"', "'")
            break
        }
    }
}

if (-not $backendUrl) {
    Write-Warning "EXPO_PUBLIC_BACKEND_URL is not set in mobile/.env or environment; release build will default to http://localhost:8000!"
} elseif ($backendUrl -match "localhost|127\.0\.0\.1|10\.0\.2\.2") {
    Write-Warning "EXPO_PUBLIC_BACKEND_URL is set to '$backendUrl' (local address). Set your live https://...onrender.com URL in mobile/.env before shipping!"
} else {
    Write-Host "Backend URL: $backendUrl" -ForegroundColor Green
}

# 3. Check release keystore signing environment variables
$signingVars = @(
    "SECONDLOOK_UPLOAD_STORE_FILE",
    "SECONDLOOK_UPLOAD_STORE_PASSWORD",
    "SECONDLOOK_UPLOAD_KEY_ALIAS",
    "SECONDLOOK_UPLOAD_KEY_PASSWORD"
)
$missingSigning = $signingVars | Where-Object { [string]::IsNullOrWhiteSpace([Environment]::GetEnvironmentVariable($_)) }
if ($missingSigning.Count -gt 0) {
    Write-Warning "Missing signing env var(s): $($missingSigning -join ', '). Gradle will fall back to the Android debug keystore (not for dApp Store distribution)."
} else {
    Write-Host "Release keystore configured via SECONDLOOK_UPLOAD_* environment variables." -ForegroundColor Green
}

# 4. Run Expo prebuild (unless skipped) and assembleRelease
if (-not $SkipPrebuild) {
    Write-Host "`nRunning expo prebuild -p android --clean..." -ForegroundColor Cyan
    npx expo prebuild -p android --clean
    if ($LASTEXITCODE -ne 0) { throw "expo prebuild failed with exit code $LASTEXITCODE" }
}

$androidDir = Join-Path $mobileDir "android"
$gradlew = Join-Path $androidDir "gradlew.bat"
if (-not (Test-Path $gradlew)) {
    throw "gradlew.bat not found at $gradlew. Run without -SkipPrebuild."
}

Write-Host "`nBuilding standalone release APK (:app:assembleRelease)..." -ForegroundColor Cyan
Push-Location $androidDir
try {
    & $gradlew :app:assembleRelease
    if ($LASTEXITCODE -ne 0) { throw "gradlew :app:assembleRelease failed with exit code $LASTEXITCODE" }
} finally {
    Pop-Location
}

$apkPath = Join-Path $androidDir "app\build\outputs\apk\release\app-release.apk"
if (-not (Test-Path $apkPath)) {
    throw "Expected APK not found at $apkPath"
}

$apkInfo = Get-Item $apkPath
$sizeMb = [Math]::Round($apkInfo.Length / 1MB, 2)
Write-Host "`nRelease APK built successfully!" -ForegroundColor Green
Write-Host "Path: $apkPath ($sizeMb MB)" -ForegroundColor White

# 5. Verify APK signing certificate if apksigner is available
$buildToolsRoot = Join-Path $env:ANDROID_HOME "build-tools"
$apksigner = Get-ChildItem $buildToolsRoot -Recurse -Filter "apksigner.bat" -ErrorAction SilentlyContinue | Sort-Object FullName -Descending | Select-Object -First 1
if ($apksigner) {
    Write-Host "`nVerifying APK signature with $($apksigner.FullName)..." -ForegroundColor Cyan
    & $apksigner.FullName verify --print-certs $apkPath
}
