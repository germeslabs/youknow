import { execFile } from "node:child_process";
import { join, resolve } from "node:path";
import type { Desktop } from "./desktop";

/**
 * Reads and presses the page through UI Automation, the interface of screen readers, with the PowerShell of Windows itself.
 * The page belongs to processes of WebView2, but its elements hang under the window of the app. So the window is found by
 * the process of the app, and everything below it is walked. Chromium builds this tree only after somebody has asked for
 * it: the first answer can be a window without a page, and then the script asks again.
 */

/** Values come only from variables of the environment, never as a part of this text. */
const prelude = String.raw`
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
# The streams themselves: PowerShell would answer in the code page of the console, and with errors as XML.
function Send([IO.Stream] $stream, [string] $text) {
  $bytes = [Text.Encoding]::UTF8.GetBytes($text)
  $stream.Write($bytes, 0, $bytes.Length)
  $stream.Flush()
}
trap {
  Send ([Console]::OpenStandardError()) ($_.Exception.Message + [Environment]::NewLine + $_.InvocationInfo.PositionMessage)
  exit 1
}
`;

const tree = String.raw`
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
$types = [Windows.Automation.ControlType]
$automation = [Windows.Automation.AutomationElement]
$appId = [int] $env:WINDOW_TEST_PID

# Properties come together with each element, so one that disappears meanwhile can still be named.
$cache = New-Object Windows.Automation.CacheRequest
$cache.Add($automation::NameProperty)
$cache.Add($automation::ControlTypeProperty)
$cache.Add($automation::IsEnabledProperty)
# The raw view keeps the paragraphs, which say what belongs to one sentence.
$walker = [Windows.Automation.TreeWalker]::RawViewWalker

function Clean([string] $text) { return ($text -replace '\s+', ' ').Trim() }

function Add-Found([string] $text, [string] $above, $element, [bool] $inPage) {
  $name = Clean $text
  # The text inside of a button repeats the name of the button.
  if ($name -eq '' -or $name -ceq $above) { return }
  $script:found.Add([pscustomobject] @{ Name = $name; Element = $element; InPage = $inPage })
}

# $child is the first child of an element with the name $above.
function Visit($child, [string] $above, [bool] $inPage) {
  # A sentence with a variable in it is several texts next to each other.
  $sentence = ''
  while ($null -ne $child) {
    $name = $child.Cached.Name
    $type = $child.Cached.ControlType
    $inner = $walker.GetFirstChild($child, $cache)
    if ($type -eq $types::Text -and $null -eq $inner) {
      $sentence += $name
    } else {
      Add-Found $sentence $above $null $inPage
      $sentence = ''
      Add-Found $name $above $child $inPage
      if ($null -ne $inner) { Visit $inner (Clean $name) ($inPage -or $type -eq $types::Document) }
    }
    $child = $walker.GetNextSibling($child, $cache)
  }
  Add-Found $sentence $above $null $inPage
}

# Fills $found and returns the number of windows. A hidden window is not among them.
function Read-Windows {
  $script:found = New-Object Collections.Generic.List[object]
  $ofApp = New-Object Windows.Automation.PropertyCondition($automation::ProcessIdProperty, $appId)
  $windows = $automation::RootElement.FindAll([Windows.Automation.TreeScope]::Children, $ofApp)
  foreach ($window in $windows) {
    $window = $window.GetUpdatedCache($cache)
    Add-Found $window.Cached.Name '' $window $false
    Visit ($walker.GetFirstChild($window, $cache)) (Clean $window.Cached.Name) $false
  }
  return $windows.Count
}

function Get-Lines { return ($script:found | ForEach-Object { $_.Name }) -join [char] 10 }
$found = New-Object Collections.Generic.List[object]
$clock = [Diagnostics.Stopwatch]::StartNew()
`;

const readTexts = String.raw`
$problem = $null
while ($true) {
  try {
    $problem = $null
    if ((Read-Windows) -eq 0) { break }
    if (@($found | Where-Object { $_.InPage }).Count -gt 0) { break }
  } catch {
    # The page changed during the walk.
    $problem = $_.Exception.Message
  }
  if ($clock.Elapsed.TotalSeconds -gt 15) { break }
  Start-Sleep -Milliseconds 300
}
if ($null -ne $problem) { throw "The windows of process $appId cannot be read: $problem" }
Send ([Console]::OpenStandardOutput()) (Get-Lines)
`;

const pressOne = String.raw`
$wanted = Clean $env:WINDOW_TEST_NAME
$pressable = $types::Button, $types::SplitButton, $types::TabItem, $types::Hyperlink, $types::MenuItem, $types::CheckBox, $types::RadioButton
$target = $null
while ($true) {
  try {
    $windows = Read-Windows
    $same = @($found | Where-Object {
      $_.Name -ceq $wanted -and $null -ne $_.Element -and $pressable -contains $_.Element.Cached.ControlType
    })
    # The frame of the window has buttons too, such as "Close".
    $own = @($same | Where-Object { $_.InPage })
    if ($own.Count -gt 0) { $same = $own }
    $why = if ($windows -eq 0) { 'the app has no visible window' }
      elseif ($same.Count -eq 0) { 'there is none' }
      elseif ($same.Count -gt 1) { "there are $($same.Count)" }
      elseif (-not $same[0].Element.Cached.IsEnabled) { 'it is disabled' }
      else { $null }
    if ($null -eq $why) { $target = $same[0].Element; break }
  } catch {
    $why = $_.Exception.Message
  }
  if ($clock.Elapsed.TotalSeconds -gt 15) { break }
  Start-Sleep -Milliseconds 300
}
if ($null -eq $target) {
  throw "Cannot press '$wanted': $why. The windows of process $appId show:$([char] 10)$(Get-Lines)"
}

$pattern = $null
try {
  if ($target.TryGetCurrentPattern([Windows.Automation.InvokePattern]::Pattern, [ref] $pattern)) {
    $pattern.Invoke()
  } elseif ($target.TryGetCurrentPattern([Windows.Automation.TogglePattern]::Pattern, [ref] $pattern)) {
    $pattern.Toggle()
  } elseif ($target.TryGetCurrentPattern([Windows.Automation.SelectionItemPattern]::Pattern, [ref] $pattern)) {
    $pattern.Select()
  }
} catch {
  # "Quit" can end the app before it answers.
  if (@([Diagnostics.Process]::GetProcesses() | Where-Object { $_.Id -eq $appId }).Count -gt 0) {
    throw "Pressing '$wanted' failed: $($_.Exception.Message)"
  }
}
if ($null -eq $pattern) { throw "'$wanted' has no action that UI Automation can start" }
`;

const saveScreen = String.raw`
Add-Type -AssemblyName System.Drawing, System.Windows.Forms
$screen = [Windows.Forms.SystemInformation]::VirtualScreen
$image = New-Object Drawing.Bitmap($screen.Width, $screen.Height)
$graphics = [Drawing.Graphics]::FromImage($image)
$graphics.CopyFromScreen($screen.Location, [Drawing.Point]::Empty, $screen.Size)
$image.Save($env:WINDOW_TEST_FILE, [Drawing.Imaging.ImageFormat]::Png)
$graphics.Dispose()
$image.Dispose()
`;

/** Longer than the 15 seconds in which the scripts wait for the page, because a cold PowerShell needs seconds to start. */
const LIMIT_MS = 60_000;

function powershell(script: string, values: Record<string, string>): Promise<string> {
  // oxlint-disable-next-line node/no-process-env -- where Windows is, and what PowerShell needs to start
  const environment = process.env;
  const root = environment["SystemRoot"] ?? "C:\\Windows";
  // A newer PowerShell above us names its own modules here, and Windows PowerShell cannot load those.
  const inherited = Object.entries(environment).filter(
    ([name]) => name.toLowerCase() !== "psmodulepath",
  );
  const encoded = Buffer.from(prelude + script, "utf16le").toString("base64");
  return new Promise((done, fail) => {
    execFile(
      join(root, "System32\\WindowsPowerShell\\v1.0\\powershell.exe"),
      ["-NoLogo", "-NoProfile", "-NonInteractive", "-EncodedCommand", encoded],
      {
        encoding: "utf8",
        env: { ...Object.fromEntries(inherited), ...values },
        maxBuffer: 16 * 1024 * 1024,
        timeout: LIMIT_MS,
        windowsHide: true,
      },
      (error, stdout, stderr) => {
        if (!error) return done(stdout);
        // Not the message of the error: it repeats the whole encoded script.
        const reason = error.killed
          ? `did not end in ${LIMIT_MS / 1000} seconds`
          : `failed with ${error.code}`;
        fail(new Error(`PowerShell ${reason}: ${stderr.trim() || "it wrote no error"}\n${stdout}`));
      },
    );
  });
}

export const windows: Desktop = {
  texts: (pid) => powershell(tree + readTexts, { WINDOW_TEST_PID: String(pid) }),
  async press(pid, name) {
    await powershell(tree + pressOne, { WINDOW_TEST_PID: String(pid), WINDOW_TEST_NAME: name });
  },
  async screenshot(file) {
    // PowerShell has another current folder.
    await powershell(saveScreen, { WINDOW_TEST_FILE: resolve(file) });
  },
};
