# Run from the checkout to package its committed HEAD on MyServer-Windows.
param(
    [ValidatePattern('^[A-Za-z0-9][A-Za-z0-9._-]*$')]
    [string]$BuildHost = 'MyServer-Windows',
    [ValidatePattern('^[A-Za-z]:[\\/][A-Za-z0-9_. \\/-]+$')]
    [string]$BuildRoot = 'C:\Users\admin\source\repos\cherry-studio-build-20261016',
    [string[]]$RendererTest = @(),
    [string]$OutputDirectory,
    [switch]$Rebuild,
    [ValidateRange(0, 9)]
    [int]$CompressionLevel = 1,
    [string]$WorkerRequest
)

$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$sshOptions = @('-o', 'BatchMode=yes', '-o', 'ConnectTimeout=10')

function Read-Checkout {
    param([string]$Root)

    $repo = Join-Path $Root 'repo'
    $busy = Get-CimInstance Win32_Process -Filter "Name='node.exe' OR Name='electron.exe' OR Name='makensis.exe'" |
        Where-Object { $_.CommandLine -and $_.CommandLine.IndexOf($repo, [StringComparison]::OrdinalIgnoreCase) -ge 0 }
    if ($busy) { throw "Build checkout is in use: $repo" }
    if (!(Test-Path -LiteralPath $repo)) { return '' }
    $dirty = @(git -C $repo status --porcelain)
    if ($LASTEXITCODE -ne 0 -or $dirty.Count) { throw "Build checkout is not clean: $repo" }
    $head = git -C $repo rev-parse HEAD
    if ($LASTEXITCODE -ne 0 -or $head -notmatch '^[0-9a-f]{40}$') { throw "Invalid build checkout HEAD: $repo" }
    return $head
}

function Invoke-RemotePowerShell([string]$Command) {
    $encoded = [Convert]::ToBase64String([Text.Encoding]::Unicode.GetBytes($Command))
    & ssh @sshOptions -o ServerAliveInterval=20 $BuildHost powershell -NoProfile -NonInteractive -ExecutionPolicy Bypass -EncodedCommand $encoded
}

function Read-PeMachine([string]$Path) {
    $reader = [IO.BinaryReader]::new([IO.File]::OpenRead($Path))
    try {
        $reader.BaseStream.Position = 0x3c
        $reader.BaseStream.Position = $reader.ReadInt32()
        if ($reader.ReadUInt32() -ne 0x4550) { throw "Invalid PE header: $Path" }
        return '0x{0:X4}' -f $reader.ReadUInt16()
    } finally {
        $reader.Dispose()
    }
}

function Invoke-BuildStage([string]$Name, [string]$Command) {
    $log = Join-Path $runDirectory "$Name.log"
    $timer = [Diagnostics.Stopwatch]::StartNew()
    Write-Host "[$([DateTime]::UtcNow.ToString('o'))] $Name started. Log: $log"
    # Windows PowerShell treats native stderr as ErrorRecord on redirection.
    & cmd.exe /d /c "$Command > `"$log`" 2>&1"
    $code = $LASTEXITCODE
    $result.stages[$Name] = @{ seconds = [Math]::Round($timer.Elapsed.TotalSeconds, 2); exitCode = $code }
    Write-Host "[$([DateTime]::UtcNow.ToString('o'))] $Name finished in $($result.stages[$Name].seconds)s (exit $code)."
    if ($code -ne 0) {
        $result.exitCode = $code
        Get-Content -LiteralPath $log -Tail 30 | Write-Host
        throw "$Name failed. See $log"
    }
}

if ($WorkerRequest) {
    $request = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($WorkerRequest)) | ConvertFrom-Json
    if ($env:COMPUTERNAME -ne $request.computer) { throw 'Build host changed after discovery.' }
    $runDirectory = $PSScriptRoot
    $root = Split-Path -Parent $runDirectory
    $repo = Join-Path $root 'repo'
    $result = [ordered]@{
        commit = $request.commit
        host = $env:COMPUTERNAME
        repository = $repo
        logs = $runDirectory
        stages = [ordered]@{}
        exitCode = 1
    }
    $lock = $null
    try {
        $lock = [IO.File]::Open((Join-Path $root 'build.lock'), 'OpenOrCreate', 'ReadWrite', 'None')
        $activeHead = Read-Checkout $root
        if ($activeHead -ne $request.base) { throw 'Build checkout moved after discovery.' }
        if ($activeHead -ne $request.commit) {
            if (!$request.hasCommit) {
                $bundle = Join-Path $runDirectory 'source.bundle'
                if ((Get-Item -LiteralPath $bundle).Length -ne $request.bundleBytes -or
                    (Get-FileHash -LiteralPath $bundle -Algorithm SHA256).Hash -ne $request.bundleHash) {
                    throw 'Transferred Git bundle does not match its local checksum.'
                }
                if (!$activeHead) {
                    & git init $repo
                    if ($LASTEXITCODE -ne 0) { throw 'Could not initialize build checkout.' }
                }
                & git -C $repo bundle verify $bundle
                if ($LASTEXITCODE -ne 0) { throw 'Could not verify Git bundle prerequisites.' }
                & git -C $repo fetch --no-tags --no-write-fetch-head $bundle HEAD
                if ($LASTEXITCODE -ne 0) { throw 'Could not fetch Git bundle.' }
            } else {
                Write-Host 'Reusing the requested Git revision already on the build host.'
            }
            & git -C $repo switch --detach $request.commit
            if ($LASTEXITCODE -ne 0) { throw 'Could not check out the requested commit.' }
        }
        if ((Read-Checkout $root) -ne $request.commit) { throw 'Build checkout is at the wrong commit.' }
        Set-Location -LiteralPath $repo
        $toolsDirectory = Join-Path $root 'tools'
        $env:Path = "$toolsDirectory;$env:Path"
        if (!(Get-Command pnpm.cmd -ErrorAction SilentlyContinue)) {
            New-Item -ItemType Directory -Path $toolsDirectory -Force | Out-Null
            & corepack enable --install-directory $toolsDirectory
            if ($LASTEXITCODE -ne 0) { throw 'Could not provision the pnpm shim.' }
        }
        $package = Get-Content -Raw -LiteralPath package.json | ConvertFrom-Json
        $result.node = & node --version
        $result.pnpm = & pnpm --version
        if ($LASTEXITCODE -ne 0 -or "pnpm@$($result.pnpm)" -ne ($package.packageManager -split '\+')[0]) {
            throw "Expected the pnpm version pinned in package.json: $($package.packageManager)"
        }
        $env:CI = '1'
        $env:NO_COLOR = '1'
        $env:ELECTRON_BUILDER_COMPRESSION_LEVEL = [string]$request.compressionLevel
        if (!$request.rebuild) {
            $env:CHERRY_WINDOWS_BUILD_CACHE = Join-Path $root 'test-build-cache'
        } else {
            Remove-Item Env:CHERRY_WINDOWS_BUILD_CACHE -ErrorAction SilentlyContinue
        }
        $env:VALIDATION_SKIP_WORKSPACE_BUILD = 'true'
        try {
            Invoke-BuildStage 'install' 'pnpm install --frozen-lockfile'
        } finally {
            Remove-Item Env:VALIDATION_SKIP_WORKSPACE_BUILD
        }
        $buildStart = [DateTime]::UtcNow
        Invoke-BuildStage 'build' 'pnpm run build:win:x64:test'
        $buildLog = Join-Path $runDirectory 'build.log'
        $result.workspaceSQLiteABI = [bool](Select-String -LiteralPath $buildLog -SimpleMatch '[build:win:x64:test] better-sqlite3 Electron ABI verification passed')
        $result.packagedSQLiteABI = [bool](Select-String -LiteralPath $buildLog -SimpleMatch '[build:win:x64:test] Packaged better-sqlite3 ABI verification passed')
        if (!$result.workspaceSQLiteABI -or !$result.packagedSQLiteABI) { throw 'SQLite ABI verification is incomplete.' }
        $result.peMachine = Read-PeMachine (Join-Path $repo 'dist\win-unpacked\Cherry Studio.exe')
        if ($result.peMachine -ne '0x8664') { throw 'Packaged Electron is not x64.' }
        $result.installerCacheHit = [bool](Select-String -LiteralPath $buildLog -SimpleMatch '[build-cache] installer: hit')
        $installerName = "Cherry-Studio-$($package.version)-win-x64-setup.exe"
        $installer = Get-Item -LiteralPath (Join-Path $repo "dist\$installerName")
        if (!$result.installerCacheHit -and $installer.LastWriteTimeUtc -lt $buildStart) { throw 'Expected a fresh x64 installer.' }
        $result.installer = Join-Path $runDirectory $installer.Name
        Copy-Item -LiteralPath $installer.FullName -Destination $result.installer
        $result.installerBytes = (Get-Item -LiteralPath $result.installer).Length
        $result.installerSHA256 = (Get-FileHash -LiteralPath $result.installer -Algorithm SHA256).Hash
        $result.authenticode = (Get-AuthenticodeSignature -LiteralPath $result.installer).Status.ToString()
        if ($request.rendererTest.Count -gt 0) {
            $tests = foreach ($test in $request.rendererTest) {
                if ($test -notmatch '^src/renderer/[A-Za-z0-9_./-]+\.(test|spec)\.tsx?$' -or $test -match '(^|/)\.\.(/|$)' -or
                    !(Test-Path -LiteralPath $test -PathType Leaf)) { throw "Invalid renderer test file: $test" }
                $test
            }
            Invoke-BuildStage 'tests-renderer' "pnpm exec vitest run --project renderer $($tests -join ' ')"
            Select-String -LiteralPath (Join-Path $runDirectory 'tests-renderer.log') -Pattern '^\s*Test Files|^\s*Tests' |
                ForEach-Object { Write-Host $_.Line }
        }
        if ((Read-Checkout $root) -ne $request.commit) { throw 'Build changed the checkout.' }
        $result.exitCode = 0
    } catch {
        $result.error = $_.Exception.Message
        Write-Host $result.error
    } finally {
        $json = $result | ConvertTo-Json -Depth 5 -Compress
        $json | Set-Content -LiteralPath (Join-Path $runDirectory 'result.json') -Encoding UTF8
        if ($lock) { $lock.Dispose() }
        Write-Output "RESULT $json"
    }
    exit $result.exitCode
}

$overall = [Diagnostics.Stopwatch]::StartNew()
Set-Location -LiteralPath (Split-Path -Parent $PSScriptRoot)
$head = git rev-parse HEAD
if ($LASTEXITCODE -ne 0 -or $head -notmatch '^[0-9a-f]{40}$') { throw 'Could not resolve committed HEAD.' }
if (@(git status --porcelain -- scripts/build-win-x64-remote.ps1).Count) {
    throw 'Commit this build dispatcher before using it.'
}
if ($OutputDirectory) {
    $OutputDirectory = (Resolve-Path -LiteralPath $OutputDirectory).Path
    if (!(Test-Path -LiteralPath $OutputDirectory -PathType Container)) { throw 'Output directory is not a directory.' }
}
$BuildRoot = [IO.Path]::GetFullPath($BuildRoot).TrimEnd('\')
$runName = "run-$($head.Substring(0, 12))-$([DateTime]::UtcNow.ToString('yyyyMMdd-HHmmss'))-$([Guid]::NewGuid().ToString('N').Substring(0, 8))"
$discovery = @(
    "`$ErrorActionPreference = 'Stop'"
    "`$ProgressPreference = 'SilentlyContinue'"
    "function Read-Checkout { ${function:Read-Checkout} }"
    "`$base = Read-Checkout '$BuildRoot'"
    "`$hasCommit = `$base -and ((git -C (Join-Path '$BuildRoot' 'repo') rev-parse --verify --quiet '$head^{commit}') -eq '$head')"
    "`$shallow = `$base -and !`$hasCommit -and ((git -C (Join-Path '$BuildRoot' 'repo') rev-parse --is-shallow-repository) -eq 'true')"
    "`$freeGiB = [Math]::Round((Get-PSDrive -Name '$($BuildRoot.Substring(0, 1))').Free / 1GB, 2)"
    "`$runDirectory = Join-Path '$BuildRoot' '$runName'"
    'New-Item -ItemType Directory -Path $runDirectory | Out-Null'
    '@{ computer = $env:COMPUTERNAME; base = $base; hasCommit = $hasCommit; shallow = $shallow; directory = $runDirectory; freeGiB = $freeGiB } | ConvertTo-Json -Compress'
) -join "`n"
$remote = Invoke-RemotePowerShell $discovery | ConvertFrom-Json
if ($LASTEXITCODE -ne 0 -or !$remote.directory) { throw 'Could not discover an idle build checkout.' }
Write-Host "$($remote.computer) has $($remote.freeGiB) GiB free. Remote build logs: $($remote.directory)"
$remoteDirectory = $remote.directory.Replace('\', '/')
$transport = "${BuildHost}:$remoteDirectory"
$request = @{
    computer = $remote.computer
    base = $remote.base
    hasCommit = $remote.hasCommit
    commit = $head
    rendererTest = @($RendererTest)
    rebuild = [bool]$Rebuild
    compressionLevel = $CompressionLevel
}
$temp = Join-Path ([IO.Path]::GetTempPath()) "cherry-$runName"
New-Item -ItemType Directory -Path $temp | Out-Null
$bundle = Join-Path $temp 'source.bundle'
try {
    $transfer = @($PSCommandPath)
    if ($remote.base -ne $head -and !$remote.hasCommit) {
        $range = @('HEAD')
        if ($remote.base -and !$remote.shallow -and
            ((git rev-parse --verify --quiet "$($remote.base)^{commit}") -eq $remote.base)) {
            $common = git merge-base $remote.base $head
            if ($LASTEXITCODE -eq 0 -and $common -match '^[0-9a-f]{40}$') { $range += "^$common" }
        }
        & git bundle create $bundle @range
        if ($LASTEXITCODE -ne 0) { throw 'Could not create Git bundle.' }
        & git bundle verify $bundle
        if ($LASTEXITCODE -ne 0) { throw 'Could not verify Git bundle.' }
        $request.bundleBytes = (Get-Item -LiteralPath $bundle).Length
        $request.bundleHash = (Get-FileHash -LiteralPath $bundle -Algorithm SHA256).Hash
        $transfer += $bundle
    }
    & scp -B -o ConnectTimeout=10 @transfer "$transport/"
    if ($LASTEXITCODE -ne 0) { throw 'Could not transfer the build dispatcher and Git bundle.' }
    $worker = [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes(($request | ConvertTo-Json -Compress)))
    $completed = $null
    Invoke-RemotePowerShell "& '$remoteDirectory/build-win-x64-remote.ps1' -WorkerRequest '$worker'; exit `$LASTEXITCODE" |
        ForEach-Object {
            Write-Host $_
            if ($_ -like 'RESULT *') { $completed = $_.Substring(7) | ConvertFrom-Json }
        }
    $remoteExit = $LASTEXITCODE
    if ($remoteExit -ne 0 -or !$completed -or $completed.exitCode -ne 0) {
        if ($remoteExit -ne 0) { exit $remoteExit }
        throw "Remote build did not report success. Logs: $($remote.directory)"
    }
    if ($OutputDirectory) {
        $name = [IO.Path]::GetFileNameWithoutExtension($completed.installer) + "-$($head.Substring(0, 12)).exe"
        $destination = Join-Path $OutputDirectory $name
        if (Test-Path -LiteralPath $destination) {
            $destination = Join-Path $OutputDirectory ([IO.Path]::GetFileNameWithoutExtension($name) + "-$($runName.Substring(17)).exe")
        }
        $download = Join-Path $OutputDirectory ".$runName.installer.partial"
        $downloadOptions = @('-B', '-o', 'ConnectTimeout=10')
        $downloadSource = "${BuildHost}:$($completed.installer.Replace('\', '/'))"
        try {
            $downloadTimer = [Diagnostics.Stopwatch]::StartNew()
            & scp @downloadOptions -X buffer=131072 -X nrequests=128 $downloadSource $download
            if ($LASTEXITCODE -ne 0) {
                & scp @downloadOptions $downloadSource $download
            }
            if ($LASTEXITCODE -ne 0) { throw 'Could not download verified installer.' }
            $downloadTimer.Stop()
            $verificationTimer = [Diagnostics.Stopwatch]::StartNew()
            if ((Get-Item -LiteralPath $download).Length -ne $completed.installerBytes -or
                (Get-FileHash -LiteralPath $download -Algorithm SHA256).Hash -ne $completed.installerSHA256) {
                throw 'Downloaded installer does not match the remote size and checksum.'
            }
            Move-Item -LiteralPath $download -Destination $destination
            $verificationTimer.Stop()
            Write-Host "Local installer: $destination"
            $delivery = @{
                seconds = [Math]::Round($overall.Elapsed.TotalSeconds, 2)
                downloadSeconds = [Math]::Round($downloadTimer.Elapsed.TotalSeconds, 2)
                verificationSeconds = [Math]::Round($verificationTimer.Elapsed.TotalSeconds, 2)
                compressionLevel = $CompressionLevel
                installerBytes = $completed.installerBytes
            }
            Write-Output "DELIVERY $($delivery | ConvertTo-Json -Compress)"
        } finally {
            if (Test-Path -LiteralPath $download) { Remove-Item -LiteralPath $download }
        }
    }
} finally {
    if (Test-Path -LiteralPath $bundle) { Remove-Item -LiteralPath $bundle }
    if (!(Get-ChildItem -LiteralPath $temp -Force)) { Remove-Item -LiteralPath $temp }
}
