# Creates a user, a service and a folder, runs the stand twice and removes everything again. Needs an administrator, so it
# runs only on a build server: see ../separate_account.rs.
#
#   same     the holder runs as the ordinary user, as the wallet would today. The probe has to reach everything.
#   service  the holder runs as a service with an account of its own.
#
# The probe is the same program with the same ordinary user both times.
$ErrorActionPreference = 'Stop'
$service = 'YouKnowIsolationStand'
$user = 'yk-agent'
$root = 'C:\youknow-isolation-stand'

function Invoke-Checked([scriptblock] $command) {
    $output = & $command 2>&1
    if ($LASTEXITCODE -ne 0) { throw "$command failed: $output" }
}

function Wait-File([string] $path) {
    foreach ($attempt in 1..150) {
        if (Test-Path $path) { return }
        Start-Sleep -Milliseconds 200
    }
    throw "$path did not appear"
}

try {
    $password = "Yk1!$([Guid]::NewGuid())"
    $secure = ConvertTo-SecureString $password -AsPlainText -Force
    New-LocalUser -Name $user -Password $secure | Out-Null
    # The well-known group of ordinary users, in any language of Windows.
    Add-LocalGroupMember -SID 'S-1-5-32-545' -Member $user
    $login = New-Object PSCredential ".\$user", $secure

    foreach ($folder in 'same', 'service', 'public') { New-Item -ItemType Directory "$root\$folder" -Force | Out-Null }
    Add-Type -Path "$PSScriptRoot\stand.cs" -OutputAssembly "$root\service\stand.exe" -OutputType ConsoleApplication `
        -ReferencedAssemblies 'System.ServiceProcess'
    Copy-Item "$root\service\stand.exe" "$root\same\stand.exe"
    Copy-Item "$root\service\stand.exe" "$root\public\stand.exe"

    Invoke-Checked { sc.exe create $service binPath= "$root\service\stand.exe service service $root\service $root\public" obj= "NT SERVICE\$service" }
    # Administrators and the system keep access, as with any installed program.
    Invoke-Checked { icacls.exe "$root\service" /inheritance:r /grant '*S-1-5-32-544:(OI)(CI)F' '*S-1-5-18:(OI)(CI)F' "NT SERVICE\${service}:(OI)(CI)M" /T }
    Invoke-Checked { icacls.exe "$root\same" /inheritance:r /grant '*S-1-5-32-544:(OI)(CI)F' "${user}:(OI)(CI)M" /T }
    Invoke-Checked { icacls.exe "$root\public" /grant '*S-1-5-32-545:(OI)(CI)M' "NT SERVICE\${service}:(OI)(CI)M" /T }

    try { Start-Service $service } catch {
        sc.exe query $service
        Get-WinEvent -FilterHashtable @{ LogName = 'System', 'Application'; StartTime = (Get-Date).AddMinutes(-1); Level = 1, 2, 3 } |
            Select-Object -First 8 | ForEach-Object { "$($_.ProviderName) $($_.Id): $($_.Message)" }
        throw
    }
    Start-Process -Credential $login -WorkingDirectory "$root\public" -FilePath "$root\same\stand.exe" `
        -ArgumentList 'holder', 'same', "$root\same", "$root\public"

    foreach ($case in 'same', 'service') {
        Wait-File "$root\public\$case.holder"
        Start-Process -Credential $login -WorkingDirectory "$root\public" -FilePath "$root\public\stand.exe" `
            -ArgumentList 'probe', $case, "$root\$case", "$root\public"
        Wait-File "$root\public\$case.probe"
        Get-Content "$root\public\$case.holder" | Where-Object { $_ -match '^(account|credential)' } | ForEach-Object { "$case holder $_" }
        Get-Content "$root\public\$case.probe" | ForEach-Object { "$case $_" }
    }
} finally {
    $ErrorActionPreference = 'Continue'
    Stop-Service $service -ErrorAction SilentlyContinue
    sc.exe delete $service | Out-Null
    Get-Process stand -ErrorAction SilentlyContinue | Stop-Process -Force
    Remove-LocalUser $user -ErrorAction SilentlyContinue
    Start-Sleep 1
    Remove-Item $root -Recurse -Force -ErrorAction SilentlyContinue
}
