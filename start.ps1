param([switch]$WslEngine, [string]$JavacPath)

$ErrorActionPreference = 'Stop'
$docker = 'C:\Program Files\Docker\Docker\resources\bin\docker.exe'

function Invoke-ProjectDocker {
    if ($WslEngine) {
        & wsl.exe -d database-work-engine -u root -- docker @args
    } else {
        & $docker @args
    }
}

if (-not $WslEngine -and -not (Test-Path -LiteralPath $docker)) {
    $docker = (Get-Command docker -ErrorAction Stop).Source
}

Push-Location $PSScriptRoot
try {
    & (Join-Path $PSScriptRoot 'get-jdbc-driver.ps1')
    if ($WslEngine) {
        $env:WSL_UTF8 = '1'
        & wsl.exe -d database-work-engine -u root -- docker version --format '{{.Server.Version}}' | Out-Null
        if ($LASTEXITCODE) {
            throw 'Start the project Docker Engine inside database-work-engine before continuing. See README.md.'
        }
        & wsl.exe -d database-work-engine -u root -- docker image inspect campus-library-java:17 --format '{{.Id}}' 2>$null | Out-Null
        if ($LASTEXITCODE -eq 0) {
            $env:JAVA_BASE = 'campus-library-java:17'
            if (($env:WSLENV -split ':') -notcontains 'JAVA_BASE/u') {
                $env:WSLENV = (@($env:WSLENV, 'JAVA_BASE/u') | Where-Object { $_ }) -join ':'
            }
        }
    }
    if (-not (Test-Path -LiteralPath '.env')) {
        $random = [Security.Cryptography.RandomNumberGenerator]::Create()
        try {
            $adminBytes = New-Object byte[] 10
            $appBytes = New-Object byte[] 10
            $random.GetBytes($adminBytes)
            $random.GetBytes($appBytes)
        } finally { $random.Dispose() }
        $admin = 'Ga7@' + [BitConverter]::ToString($adminBytes).Replace('-', '')
        $app = 'Li7@' + [BitConverter]::ToString($appBytes).Replace('-', '')
        [IO.File]::WriteAllLines((Join-Path $PSScriptRoot '.env'), @("GAUSS_ADMIN_PASSWORD=$admin", "LIBRARY_PASSWORD=$app"), [Text.Encoding]::ASCII)
    }

    if (-not $JavacPath) { $JavacPath = (Get-Command javac -ErrorAction Stop).Source }
    & $JavacPath --release 17 -encoding UTF-8 -d classes src/LibraryServer.java
    if ($LASTEXITCODE) { throw 'Compilation failed. Set -JavacPath to a Java 17 or newer JDK compiler.' }
    Invoke-ProjectDocker compose up --build -d --wait --wait-timeout 200
    if ($LASTEXITCODE) { throw 'Docker Compose startup failed' }
    Invoke-ProjectDocker compose ps
    Write-Output 'Campus library available at http://127.0.0.1:18080/'
} finally { Pop-Location }
