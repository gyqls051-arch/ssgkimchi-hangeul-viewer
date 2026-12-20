param(
    [Parameter(Mandatory)][ValidateSet('CheckInstall', 'RemoveOwned')][string] $Mode,
    [string] $Manifest
)

$ErrorActionPreference = 'Stop'

function Assert-OrdinaryDirectory([string] $Path) {
    $pending = [System.IO.DirectoryInfo]::new($Path)
    $chain = [System.Collections.Generic.Stack[string]]::new()
    while ($null -ne $pending) {
        $chain.Push($pending.FullName)
        $pending = $pending.Parent
    }
    foreach ($entry in $chain) {
        try { $attrs = [System.IO.File]::GetAttributes($entry) }
        catch [System.IO.FileNotFoundException] { return $false }
        catch [System.IO.DirectoryNotFoundException] { return $false }
        if (($attrs -band [System.IO.FileAttributes]::ReparsePoint) -or
            -not ($attrs -band [System.IO.FileAttributes]::Directory)) {
            throw 'The installation path contains a link or a non-directory.'
        }
    }
    return $true
}

try {
    $given = $env:SSAK_INSTALL_GUARD_ROOT
    if ($given -notmatch '^[A-Za-z]:\\[^\\]') { throw 'Expected an absolute local installation path.' }
    $root = [System.IO.Path]::GetFullPath($given).TrimEnd('\')
    if ($root.Length -le 3) { throw 'A drive root cannot be an installation path.' }
    $exists = Assert-OrdinaryDirectory $root
    if ($Mode -eq 'CheckInstall') {
        if ($exists -and (Get-ChildItem -LiteralPath $root -Force | Select-Object -First 1)) {
            throw 'The installation directory is not empty.'
        }
        exit 0
    }
    if (-not $exists) { exit 0 }
    $items = ConvertFrom-Json -InputObject (Get-Content -LiteralPath $Manifest -Raw -Encoding UTF8)
    foreach ($item in $items) {
        $relative = $item.path
        if ($relative -isnot [string] -or $relative -match '[\\:\*?<>|"\x00-\x1f]' -or
            ($relative -split '/' | Where-Object { -not $_ -or $_ -match '^\.{1,2}$|[. ]$' }) -or
            $item.sha256 -notmatch '^[a-f0-9]{64}$') { throw 'Invalid packaged file record.' }
    }
    foreach ($item in $items) {
        $file = Join-Path $root ($item.path.Replace('/', '\'))
        try {
            if (-not (Assert-OrdinaryDirectory ([System.IO.Path]::GetDirectoryName($file)))) { continue }
            $attrs = [System.IO.File]::GetAttributes($file)
            if (($attrs -band [System.IO.FileAttributes]::ReparsePoint) -or
                ($attrs -band [System.IO.FileAttributes]::Directory)) { continue }
            if ((Get-FileHash -LiteralPath $file -Algorithm SHA256).Hash -ieq $item.sha256) {
                [System.IO.File]::Delete($file)
            }
        } catch {
            # Unknown, inaccessible, linked and missing entries are left in place.
            continue
        }
    }
    exit 0
} catch {
    Write-Error $_ -ErrorAction Continue
    exit 1
}
