# Can an ordinary program press a button of a window with higher rights in the same desktop session?
# Only on a throwaway Windows, as an administrator. See ../README.md.
param([switch] $ThrowawayComputer)
if (-not $ThrowawayComputer) { throw 'see README.md' }
$ErrorActionPreference = 'Stop'
$root = 'C:\youknow-consent-stand'
New-Item -ItemType Directory $root -Force | Out-Null
icacls.exe $root /grant '*S-1-5-32-545:(OI)(CI)M' | Out-Null
$wpf = "$env:WINDIR\Microsoft.NET\Framework64\v4.0.30319\WPF"
Add-Type -Path "$PSScriptRoot\stand.cs" -OutputAssembly "$root\stand.exe" -OutputType ConsoleApplication -ReferencedAssemblies `
    'System.Windows.Forms', 'System.Drawing', "$wpf\UIAutomationClient.dll", "$wpf\UIAutomationTypes.dll", "$wpf\WindowsBase.dll"
[Environment]::OSVersion.VersionString
"session $((Get-Process -Id $PID).SessionId)"

function Wait-Line([string] $path, [string] $start) {
    foreach ($attempt in 1..100) {
        if ((Test-Path $path) -and (Get-Content $path | Where-Object { $_ -like "$start*" })) { return }
        Start-Sleep -Milliseconds 200
    }
    Write-Output "$path has no line $start"
}
foreach ($case in 'ordinary', 'high', 'own', 'service') {
    $window = "$root\$case.window"; $agent = "$root\$case.agent"
    if ($case -eq 'ordinary') { & "$root\stand.exe" medium window plain $window }
    elseif ($case -eq 'service') {
        $action = New-ScheduledTaskAction -Execute "$root\stand.exe" -Argument "launch $((Get-Process -Id $PID).SessionId) window own $window"
        Register-ScheduledTask youknow-consent-stand -Action $action -User 'NT AUTHORITY\SYSTEM' -RunLevel Highest -Force | Out-Null
        Start-ScheduledTask youknow-consent-stand
    }
    else { Start-Process "$root\stand.exe" -ArgumentList 'window', $(if ($case -eq 'own') { 'own' } else { 'plain' }), $window }
    Wait-Line $window 'ready'
    Start-Sleep 1
    & "$root\stand.exe" medium agent $window $agent
    Wait-Line $agent 'done'
    Get-Content $window | ForEach-Object { "$case window $_" }
    Get-Content $agent | ForEach-Object { "$case agent $_" }
    Get-Process stand -ErrorAction SilentlyContinue | Wait-Process -Timeout 40
}
Unregister-ScheduledTask youknow-consent-stand -Confirm:$false
Remove-Item $root -Recurse -Force
