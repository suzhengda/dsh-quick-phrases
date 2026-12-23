[CmdletBinding()]
param(
    [switch]$NoStart,
    [switch]$SkipStartup
)

$ErrorActionPreference = 'Stop'
$repoRoot = Split-Path -Parent $PSScriptRoot
$source = Join-Path $repoRoot 'desktop\QuickPhrasesOverlay.cs'
$outputDirectory = Join-Path $repoRoot 'desktop\bin'
$outputExe = Join-Path $outputDirectory 'QuickPhrasesOverlay.exe'
$compiler = Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'

if (-not (Test-Path -LiteralPath $compiler)) { throw "找不到 .NET Framework 的 csc.exe：$compiler" }
if (-not (Test-Path -LiteralPath $source)) { throw "找不到源文件：$source" }
New-Item -ItemType Directory -Path $outputDirectory -Force | Out-Null

Get-Process -Name QuickPhrasesOverlay -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
Start-Sleep -Milliseconds 300

& $compiler /nologo /target:winexe "/out:$outputExe" /reference:System.dll /reference:System.Core.dll /reference:System.Drawing.dll /reference:System.Windows.Forms.dll /reference:System.Web.Extensions.dll $source
if ($LASTEXITCODE -ne 0) { throw "编译失败，csc.exe 退出码 $LASTEXITCODE" }
& icacls $outputExe /setintegritylevel Medium | Out-Null
if ($LASTEXITCODE -ne 0) { throw "设置程序完整性级别失败：icacls 退出码 $LASTEXITCODE" }
Write-Host "已编译：$outputExe"

if (-not $SkipStartup) {
    $startupDirectory = [Environment]::GetFolderPath('Startup')
    $shortcutPath = Join-Path $startupDirectory 'QuickPhrasesOverlay.lnk'
    $shell = New-Object -ComObject WScript.Shell
    $shortcut = $shell.CreateShortcut($shortcutPath)
    $shortcut.TargetPath = $outputExe
    $shortcut.WorkingDirectory = $repoRoot
    $shortcut.Description = '快捷短语'
    $shortcut.Save()
    Write-Host "已创建登录启动快捷方式：$shortcutPath"
}

if (-not $NoStart) {
    $launch = Invoke-CimMethod -ClassName Win32_Process -MethodName Create -Arguments @{
        CommandLine = '"' + $outputExe + '"'
        CurrentDirectory = $repoRoot
    }
    if ($launch.ReturnValue -ne 0) { throw "悬浮窗启动失败：Win32_Process.Create 返回 $($launch.ReturnValue)" }
    Start-Sleep -Milliseconds 800
    $process = Get-Process -Name QuickPhrasesOverlay -ErrorAction SilentlyContinue | Select-Object -First 1
    if ($null -eq $process) { throw '悬浮窗进程没有启动' }
    Write-Host "已启动悬浮窗：PID $($process.Id)"
}
