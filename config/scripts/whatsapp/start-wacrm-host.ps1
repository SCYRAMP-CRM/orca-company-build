# Starts the WhatsApp host outside the caller's process tree, so it keeps running when that chat or terminal closes.
# Stop it by creating <stateDir>\stop.
param(
  [Parameter(Mandatory)][string]$Node,
  [Parameter(Mandatory)][string]$Script,
  [Parameter(Mandatory)][string]$Config
)
$ErrorActionPreference = 'Stop'
foreach ($path in $Node, $Script, $Config) { if (-not (Test-Path -LiteralPath $path)) { throw "Missing: $path" } }
$startup = New-CimInstance -ClassName Win32_ProcessStartup -ClientOnly -Property @{ ShowWindow = [uint16]0 }
$made = Invoke-CimMethod -ClassName Win32_Process -MethodName Create -Arguments @{
  CommandLine = "`"$Node`" `"$Script`" `"$Config`""
  CurrentDirectory = Split-Path -Parent $Script
  ProcessStartupInformation = $startup
}
if ($made.ReturnValue -ne 0) { throw "Start failed: $($made.ReturnValue)" }
"started pid $($made.ProcessId)"
