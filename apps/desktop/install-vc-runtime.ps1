param(
  [Parameter(Mandatory = $true)]
  [string] $DownloadDirectory
)

$ErrorActionPreference = 'Stop'

function Test-NativeSkpRuntime {
  $registry = [Microsoft.Win32.RegistryKey]::OpenBaseKey(
    [Microsoft.Win32.RegistryHive]::LocalMachine, [Microsoft.Win32.RegistryView]::Registry64
  )
  try {
    $runtime = $registry.OpenSubKey('SOFTWARE\Microsoft\VisualStudio\14.0\VC\Runtimes\x64')
    if ($null -eq $runtime) { return $false }
    try {
      $installed = $runtime.GetValue('Installed', 0) -eq 1
      $major = $runtime.GetValue('Major', 0)
      $minor = $runtime.GetValue('Minor', 0)
      if (!$installed -or $major -lt 14 -or ($major -eq 14 -and $minor -lt 51)) { return $false }
    } finally {
      $runtime.Dispose()
    }
  } finally {
    $registry.Dispose()
  }

  $systemFolder = if ([Environment]::Is64BitProcess) { 'System32' } else { 'Sysnative' }
  foreach ($library in @('msvcp140.dll', 'msvcp140_codecvt_ids.dll', 'vcruntime140.dll', 'vcruntime140_1.dll')) {
    if (!(Test-Path -LiteralPath (Join-Path (Join-Path $env:WINDIR $systemFolder) $library) -PathType Leaf)) {
      return $false
    }
  }
  return $true
}

try {
  if (Test-NativeSkpRuntime) { exit 0 }
  $installer = Join-Path $DownloadDirectory 'vc_redist.x64.exe'
  [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
  Invoke-WebRequest -UseBasicParsing -Uri 'https://aka.ms/vc14/vc_redist.x64.exe' -OutFile $installer -TimeoutSec 90
  $signature = Get-AuthenticodeSignature -LiteralPath $installer
  if ($signature.Status -ne 'Valid' -or $signature.SignerCertificate.Subject -notmatch '(?:^|,\s*)O=Microsoft Corporation(?:,|$)') {
    throw 'Microsoft runtime signature is invalid.'
  }
  $process = Start-Process -FilePath $installer -ArgumentList '/install', '/quiet', '/norestart' -WindowStyle Hidden -PassThru -Wait
  if ($process.ExitCode -eq 3010) { exit 10 }
  if (Test-NativeSkpRuntime) { exit 0 }
} catch {
  Write-Error -ErrorAction Continue $_
}
exit 1
