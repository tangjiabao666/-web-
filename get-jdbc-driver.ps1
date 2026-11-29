$ErrorActionPreference = 'Stop'

$driverDirectory = Join-Path $PSScriptRoot 'drivers'
$driverPath = Join-Path $driverDirectory 'opengauss-jdbc-3.0.0.jar'
$expectedSha256 = 'BE19FC066AF178F36845ED2160E7E1333E2CC07C33FB4A310F4B364A2B63A04B'

if (Test-Path -LiteralPath $driverPath -PathType Leaf) {
    if ((Get-FileHash -LiteralPath $driverPath -Algorithm SHA256).Hash -ne $expectedSha256) {
        throw "JDBC driver checksum mismatch. Remove or replace the file at $driverPath before retrying."
    }
    return
}

New-Item -Path $driverDirectory -ItemType Directory -Force | Out-Null
$download = Join-Path $driverDirectory ('opengauss-jdbc-' + [Guid]::NewGuid().ToString('N') + '.download')
$source = 'https://repo.maven.apache.org/maven2/org/opengauss/opengauss-jdbc/3.0.0/opengauss-jdbc-3.0.0.jar'

try {
    Invoke-WebRequest -Uri $source -OutFile $download -UseBasicParsing -TimeoutSec 60
    if ((Get-FileHash -LiteralPath $download -Algorithm SHA256).Hash -ne $expectedSha256) {
        throw 'Downloaded JDBC driver failed SHA-256 verification.'
    }
    Move-Item -LiteralPath $download -Destination $driverPath
} finally {
    if (Test-Path -LiteralPath $download -PathType Leaf) { Remove-Item -LiteralPath $download }
}
