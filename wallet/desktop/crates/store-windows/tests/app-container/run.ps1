# Registers the folder as a package without a signature, which needs the developer mode of Windows, and starts its app.
# Prints the family name of the package. With -Remove it removes the package.
param([string] $Folder, [switch] $Remove)
$ErrorActionPreference = 'Stop'
if ($Remove) {
    Get-AppxPackage YouKnow.IsolationStand | Remove-AppxPackage
    return
}
$key = 'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\AppModelUnlock'
if (-not (Test-Path $key)) { New-Item $key | Out-Null }
Set-ItemProperty $key AllowDevelopmentWithoutDevLicense 1 -Type DWord
Add-Type -AssemblyName System.Drawing
$logo = New-Object System.Drawing.Bitmap 150, 150
$logo.Save("$Folder\logo.png")
Add-AppxPackage -Register "$Folder\AppxManifest.xml"
$family = (Get-AppxPackage YouKnow.IsolationStand).PackageFamilyName
Start-Process explorer.exe "shell:AppsFolder\$family!App"
$family
