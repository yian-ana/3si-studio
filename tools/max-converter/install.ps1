# SPDX-FileCopyrightText: 2026 3SI Studio
# SPDX-License-Identifier: GPL-3.0-or-later
param([string]$Archives)
$ErrorActionPreference = 'Stop'
try { [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12 } catch {}
Add-Type -AssemblyName System.IO.Compression.FileSystem
Add-Type -AssemblyName System.Net.Http
$runtime = Join-Path $PSScriptRoot 'runtime'
if ((Test-Path -LiteralPath "$runtime/ready-1.4.0") -and
    (Test-Path -LiteralPath "$runtime/blender-4.5.18-windows-x64/blender.exe") -and
    (Test-Path -LiteralPath "$runtime/maxdrop/__init__.py") -and
    (Test-Path -LiteralPath "$runtime/zstandard/__init__.py")) { return }
if (!(Test-Path -LiteralPath $runtime)) { New-Item -ItemType Directory -Path $runtime | Out-Null }

function Download-VerifiedPackage([string[]]$Urls, [string]$Dest, [string]$ExpectedSha256) {
  $curlExe = Join-Path $env:SystemRoot 'System32\curl.exe'
  $lastErr = 'Component download failed'
  foreach ($url in $Urls) {
    if (Test-Path -LiteralPath $Dest) { Remove-Item -LiteralPath $Dest -Force -ErrorAction SilentlyContinue }
    $downloaded = $false
    if (Test-Path -LiteralPath $curlExe) {
      & $curlExe --proto '=https' --proto-redir '=https' -fsSL --connect-timeout 15 --speed-limit 204800 --speed-time 15 --max-time 600 --retry 1 $url -o $Dest 2>$null
      if ($LASTEXITCODE -eq 0 -and (Test-Path -LiteralPath $Dest)) { $downloaded = $true }
    }
    if (-not $downloaded) {
      $client = New-Object System.Net.Http.HttpClient
      $client.Timeout = [TimeSpan]::FromMinutes(10)
      $fs = $null
      try {
        $resp = $client.GetAsync($url, [System.Net.Http.HttpCompletionOption]::ResponseHeadersRead).GetAwaiter().GetResult()
        if ($resp.IsSuccessStatusCode) {
          $fs = [IO.File]::Create($Dest)
          $resp.Content.CopyToAsync($fs).GetAwaiter().GetResult()
          $fs.Flush()
          $downloaded = $true
        } else {
          $lastErr = "HTTP $([int]$resp.StatusCode) from $url"
        }
        $resp.Dispose()
      } catch {
        $lastErr = $_.Exception.Message
      } finally {
        if ($fs) { $fs.Dispose() }
        $client.Dispose()
      }
    }
    if ($downloaded -and (Test-Path -LiteralPath $Dest)) {
      $actual = (Get-FileHash -Algorithm SHA256 -LiteralPath $Dest).Hash
      if ($actual -eq $ExpectedSha256) { return }
      $lastErr = "Checksum mismatch from $url"
      Remove-Item -LiteralPath $Dest -Force -ErrorAction SilentlyContinue
    }
  }
  throw $lastErr
}

$packages = @(
  @(
    'blender.zip',
    @(
      'https://mirrors.nju.edu.cn/blender/release/Blender4.5/blender-4.5.18-windows-x64.zip',
      'https://mirrors.tuna.tsinghua.edu.cn/blender/release/Blender4.5/blender-4.5.18-windows-x64.zip',
      'https://download.blender.org/release/Blender4.5/blender-4.5.18-windows-x64.zip'
    ),
    'A30713554B8FE83E92114D7792A75CBC5204333B6EDD886852C82195572A6C34',
    '.'
  ),
  @(
    'maxdrop.zip',
    @(
      'https://dl.yiandesign.cc/max-converter/maxdrop-1.4.0.zip',
      'https://github.com/jsiovn/maxdrop/releases/download/v1.4.0/maxdrop-1.4.0.zip'
    ),
    '2846E95EABE8E7E015F646837CCE6007B8D47BA96F3F320D935D5D60BDF0DB3A',
    'maxdrop'
  ),
  @(
    'zstandard-0.25.0-cp311-cp311-win_amd64.whl',
    @(
      'https://dl.yiandesign.cc/max-converter/zstandard-0.25.0-cp311-cp311-win_amd64.whl',
      'https://mirrors.aliyun.com/pypi/packages/43/a3/c6155f5c1cce691cb80dfd38627046e50af3ee9ddc5d0b45b9b063bfb8c9/zstandard-0.25.0-cp311-cp311-win_amd64.whl',
      'https://files.pythonhosted.org/packages/43/a3/c6155f5c1cce691cb80dfd38627046e50af3ee9ddc5d0b45b9b063bfb8c9/zstandard-0.25.0-cp311-cp311-win_amd64.whl'
    ),
    'DAAB68FAADB847063D0C56F361A289C4F268706B598AFBF9AD113CBE5C38B6B2',
    '.'
  )
)

foreach ($p in $packages) {
  $file = Join-Path $runtime $p[0]
  if ($Archives) {
    $file = Join-Path $Archives $p[0]
    if ((Get-FileHash -Algorithm SHA256 -LiteralPath $file).Hash -ne $p[2]) { throw 'Component checksum mismatch' }
  } else {
    Download-VerifiedPackage -Urls $p[1] -Dest $file -ExpectedSha256 $p[2]
  }
  $base = [IO.Path]::GetFullPath((Join-Path $runtime $p[3])).TrimEnd('\') + '\'
  $zip = [IO.Compression.ZipFile]::OpenRead((Resolve-Path -LiteralPath $file).Path)
  try {
    foreach ($entry in $zip.Entries) {
      if (!$entry.Name) { continue }
      $target = [IO.Path]::GetFullPath((Join-Path $base $entry.FullName))
      if (!$target.StartsWith($base,[StringComparison]::OrdinalIgnoreCase)) { throw 'Invalid archive entry' }
      [IO.Directory]::CreateDirectory([IO.Path]::GetDirectoryName($target)) | Out-Null
      [IO.Compression.ZipFileExtensions]::ExtractToFile($entry,$target,$true)
    }
  } finally {
    $zip.Dispose()
    if (-not $Archives) { Remove-Item -LiteralPath $file -Force -ErrorAction SilentlyContinue }
  }
}
Set-Content -LiteralPath "$runtime/ready-1.4.0" -Value '4.5.18/1.4.0/0.25.0' -Encoding ascii
