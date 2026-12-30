# SPDX-FileCopyrightText: 2026 3SI Studio
# SPDX-License-Identifier: GPL-3.0-or-later
param([string]$Archives)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.IO.Compression.FileSystem
$runtime = Join-Path $PSScriptRoot 'runtime'
if ((Test-Path -LiteralPath "$runtime/ready-1.4.0") -and
    (Test-Path -LiteralPath "$runtime/blender-4.5.18-windows-x64/blender.exe") -and
    (Test-Path -LiteralPath "$runtime/maxdrop/__init__.py") -and
    (Test-Path -LiteralPath "$runtime/zstandard/__init__.py")) { return }
if (!(Test-Path -LiteralPath $runtime)) { New-Item -ItemType Directory -Path $runtime | Out-Null }
$packages = @(
  @('blender.zip','https://download.blender.org/release/Blender4.5/blender-4.5.18-windows-x64.zip','A30713554B8FE83E92114D7792A75CBC5204333B6EDD886852C82195572A6C34','.'),
  @('maxdrop.zip','https://github.com/jsiovn/maxdrop/releases/download/v1.4.0/maxdrop-1.4.0.zip','2846E95EABE8E7E015F646837CCE6007B8D47BA96F3F320D935D5D60BDF0DB3A','maxdrop'),
  @('zstandard-0.25.0-cp311-cp311-win_amd64.whl','https://files.pythonhosted.org/packages/43/a3/c6155f5c1cce691cb80dfd38627046e50af3ee9ddc5d0b45b9b063bfb8c9/zstandard-0.25.0-cp311-cp311-win_amd64.whl','DAAB68FAADB847063D0C56F361A289C4F268706B598AFBF9AD113CBE5C38B6B2','.')
)
foreach ($p in $packages) {
  $file = Join-Path $runtime $p[0]
  if ($Archives) { $file = Join-Path $Archives $p[0] }
  else {
    & "$env:SystemRoot/System32/curl.exe" --proto '=https' --proto-redir '=https' -fsSL --max-time 600 --retry 1 $p[1] -o $file
    if ($LASTEXITCODE) { throw 'Component download failed' }
  }
  if ((Get-FileHash -Algorithm SHA256 -LiteralPath $file).Hash -ne $p[2]) { throw 'Component checksum mismatch' }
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
  } finally { $zip.Dispose() }
}
Set-Content -LiteralPath "$runtime/ready-1.4.0" -Value '4.5.18/1.4.0/0.25.0' -Encoding ascii
