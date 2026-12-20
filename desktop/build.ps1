[CmdletBinding()]
param([switch]$Test)
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$web = Join-Path $PSScriptRoot 'runtime/webview'
$compiler = Join-Path $env:SystemRoot 'Microsoft.NET/Framework64/v4.0.30319/csc.exe'
$flags = @('/nologo','/target:winexe','/platform:x64','/optimize+','/codepage:65001',
    '/r:System.Web.Extensions.dll','/r:System.Drawing.dll','/r:System.Windows.Forms.dll',
    "/r:$web/Microsoft.Web.WebView2.Core.dll","/r:$web/Microsoft.Web.WebView2.WinForms.dll",
    "/win32manifest:$PSScriptRoot/Rift.manifest")
$files = @(Join-Path $PSScriptRoot 'Rift.cs')
$name = 'RIFT-Local.exe'
if ($Test) {
    $flags += '/define:RIFT_TEST'
    $files += Join-Path $root 'tests/HostCheck.cs'
    $name = 'RIFT-HostCheck.exe'
}
$output = Join-Path $root $name
& $compiler @flags "/out:$output" @files
if ($LASTEXITCODE) { throw 'RIFT host build failed' }
Get-Item -LiteralPath $output | Select-Object Name, Length, LastWriteTime
