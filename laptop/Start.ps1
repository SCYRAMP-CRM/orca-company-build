[CmdletBinding()]
param(
    [switch] $NoBrowser,
    [ValidateRange(0, 65535)]
    [int] $Port = 17788,
    [ValidateNotNullOrEmpty()]
    [string] $ProfilePath = (Join-Path $env:LOCALAPPDATA 'OrcaCompanyLaptop\profile')
)

$ErrorActionPreference = 'Stop'

$orcaOutput = Join-Path $PSScriptRoot 'out'
$orcaNodeMarker = Join-Path $orcaOutput 'orcad\.runtime-node'
$orcaSupervisor = Join-Path $PSScriptRoot 'laptop-supervisor.mjs'
if (!(Test-Path -LiteralPath $orcaNodeMarker -PathType Leaf) -or
    !(Test-Path -LiteralPath $orcaSupervisor -PathType Leaf)) {
    throw 'Orca Company is incomplete. Pull the Build checkout and try again.'
}
$orcaNodeDigest = (Get-Content -LiteralPath $orcaNodeMarker -Raw).Trim()
if ($orcaNodeDigest -notmatch '\A[a-f0-9]{64}\z') {
    throw 'The Orca Company runtime marker is invalid.'
}
$orcaBundledNode = Join-Path $orcaOutput "runtimes\node-$orcaNodeDigest\node.exe"
$orcaCache = Join-Path $env:LOCALAPPDATA "OrcaCompanyLaptop\runtimes\node-$orcaNodeDigest"
$orcaSupervisorNode = Join-Path $orcaCache 'node.exe'
if (!(Test-Path -LiteralPath $orcaBundledNode -PathType Leaf)) {
    throw 'Orca Company is incomplete. The bundled Node runtime is missing.'
}
if (!(Test-Path -LiteralPath $orcaSupervisorNode -PathType Leaf)) {
    New-Item -ItemType Directory -Path $orcaCache -Force | Out-Null
    $orcaTempNode = Join-Path $orcaCache ('node-' + [Guid]::NewGuid().ToString('N') + '.tmp')
    Copy-Item -LiteralPath $orcaBundledNode -Destination $orcaTempNode
    try {
        if ((Get-FileHash -LiteralPath $orcaTempNode).Hash -ine $orcaNodeDigest) {
            throw 'The bundled Node runtime does not match the Build runtime marker.'
        }
        try {
            [IO.File]::Move($orcaTempNode, $orcaSupervisorNode)
        } catch [IO.IOException] {
            if (!(Test-Path -LiteralPath $orcaSupervisorNode -PathType Leaf)) {
                throw
            }
        }
    } finally {
        if (Test-Path -LiteralPath $orcaTempNode -PathType Leaf) {
            Remove-Item -LiteralPath $orcaTempNode
        }
    }
}
if ((Get-FileHash -LiteralPath $orcaSupervisorNode).Hash -ine $orcaNodeDigest) {
    throw "The cached Orca runtime failed verification. Remove $orcaSupervisorNode and retry Start.cmd."
}

$orcaProfile = $ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($ProfilePath)
$orcaArgs = @('--port', $Port.ToString(), '--profile', $orcaProfile)
if (!$NoBrowser -and $env:ORCA_BACKGROUND_LAUNCH -ne '1') {
    $orcaArgs += '--open-browser'
}
& $orcaSupervisorNode $orcaSupervisor @orcaArgs | ForEach-Object {
    try {
        $orcaReady = ConvertFrom-Json -InputObject $_ -ErrorAction Stop
    } catch {
        return
    }
    if ($orcaReady.type -ne 'orca_laptop_ready') {
        return
    }

    $orcaPort = [int] $orcaReady.port
    Write-Host "Orca Company is running at http://127.0.0.1:$orcaPort/orca"
    $orcaBrowserUri = $null
    if ($orcaReady.browser -and
        [Uri]::TryCreate([string] $orcaReady.browser, [UriKind]::Absolute, [ref] $orcaBrowserUri) -and
        $orcaBrowserUri.Scheme -eq 'http' -and $orcaBrowserUri.Host -eq '127.0.0.1' -and
        $orcaBrowserUri.Port -eq $orcaPort -and $orcaBrowserUri.Fragment.StartsWith('#pairing=')) {
        try {
            Start-Process -FilePath $orcaBrowserUri.AbsoluteUri -ErrorAction Stop
        } catch {
            Write-Warning 'Could not open the browser. Start Orca again from a session that can open your browser.'
        }
    }
}
if ($LASTEXITCODE -ne 0) {
    throw "Orca stopped with exit code $LASTEXITCODE."
}
