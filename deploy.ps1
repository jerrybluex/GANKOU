<#
  一键重新部署脚本（静态站点快照上传）

  用法：
    powershell -ExecutionPolicy Bypass -File .\deploy.ps1
    powershell -ExecutionPolicy Bypass -File .\deploy.ps1 -Message "修改了三维港区灯光"

  说明：
    1. 把项目根目录的静态资源复制到系统临时目录（不包含 docs、日志、参考图片）；
    2. 调用 Trae 部署插件 CLI 创建一次新部署；
    3. 等待部署到达终态并打印站点地址。
#>
param(
  [string]$SiteId = '37ouqqmpm74vmwag0ig',
  [string]$Title = '港区电子哨兵数据校验孪生静态站点更新',
  [string]$Message = ''
)

$ErrorActionPreference = 'Stop'

$root = $PSScriptRoot
if (-not $root) { $root = Split-Path -Parent $MyInvocation.MyCommand.Path }

# 1. 定位 deployment 插件自带的 trae-deploy CLI
$pluginRoot = Join-Path $env:USERPROFILE '.trae-cn\plugins\trae-remote-official\deployment'
if (-not (Test-Path $pluginRoot)) { throw "未找到部署插件目录：$pluginRoot" }

$cli = $null
$dirs = Get-ChildItem -Path $pluginRoot -Directory | Sort-Object Name -Descending
foreach ($dir in $dirs) {
  $candidate = Join-Path $dir.FullName 'skills\deployment\bin\win32-x64\trae-deploy.exe'
  if (Test-Path $candidate) { $cli = $candidate; break }
}
if (-not $cli) {
  $found = Get-ChildItem -Path $pluginRoot -Recurse -Filter 'trae-deploy.exe' -ErrorAction SilentlyContinue | Select-Object -First 1
  if ($found) { $cli = $found.FullName }
}
if (-not $cli) { throw '未找到 trae-deploy.exe，请确认 deployment 插件已安装' }

# 2. 准备临时上传目录（只放站点运行需要的文件）
$src = Join-Path ([System.IO.Path]::GetTempPath()) ('trae-deploy-' + [guid]::NewGuid().ToString('N'))
$pub = Join-Path $src 'public'
New-Item -ItemType Directory -Path $pub -Force | Out-Null

Write-Host '正在收集静态文件...'
foreach ($file in @('index.html', 'styles.css', 'styles-sentinel.css')) {
  $from = Join-Path $root $file
  if (-not (Test-Path $from)) { throw "缺少必要文件：$file" }
  Copy-Item $from (Join-Path $pub $file)
}
foreach ($dirName in @('js', 'vendor', 'scenarios')) {
  $from = Join-Path $root $dirName
  if (-not (Test-Path $from)) { continue }
  Copy-Item $from (Join-Path $pub $dirName) -Recurse
}
# data 只上传统计 JSON，运行日志（data/trace）不上传
$dataDir = Join-Path $root 'data'
if (Test-Path $dataDir) {
  $pubData = Join-Path $pub 'data'
  New-Item -ItemType Directory -Path $pubData -Force | Out-Null
  Get-ChildItem $dataDir -File -Filter '*.json' | ForEach-Object { Copy-Item $_.FullName (Join-Path $pubData $_.Name) }
}

'{}' | Set-Content -Path (Join-Path $src 'exec.json') -Encoding ASCII

$fileCount = (Get-ChildItem $pub -Recurse -File).Count
Write-Host "待上传文件数：$fileCount"

# 3. 创建部署
$desc = "部署来源：$root 仓库根目录静态前端（index.html、js/、vendor/three、scenarios/、data/ 统计数据）；部署范围：电子哨兵港区监测数据在线校验三维孪生演示页面及其 HUD 看板与方案报表；目的：重新发布本地最新改动。"
if ($Message) { $desc = $desc + "本次改动：" + $Message }

Write-Host '正在创建部署...'
$execFile = Join-Path $src 'exec.json'
$createOutFile = Join-Path $src 'create-out.json'
$createErrFile = Join-Path $src 'create-err.log'
$createArgs = @(
  'deployments', 'create',
  '--site-id', $SiteId,
  '--title', $Title,
  '--description', $desc,
  '--type', 'static-web',
  '--source-dir', $src,
  '--execution-config', $execFile,
  '--app-tags', '289,123'
)
$prevEap = $ErrorActionPreference
$ErrorActionPreference = 'Continue'
& $cli @createArgs 1> $createOutFile 2> $createErrFile
$createExit = $LASTEXITCODE
$ErrorActionPreference = $prevEap
$createLine = Get-Content $createOutFile -Encoding UTF8 -ErrorAction SilentlyContinue | Where-Object { $_.Trim().StartsWith('{') } | Select-Object -Last 1
if (-not $createLine) {
  $errTail = ((Get-Content $createErrFile -Tail 10 -ErrorAction SilentlyContinue) -join ' ')
  throw ("部署创建失败：CLI 未返回结果（退出码 $createExit）$errTail")
}

$createResp = $createLine | ConvertFrom-Json
if (-not $createResp.ok) {
  $reason = ''
  if ($createResp.error) {
    $reason = [string]$createResp.error.message
    if ($createResp.error.code) { $reason = ([string]$createResp.error.code) + ' / ' + $reason }
  }
  if (-not $reason) { $reason = $createLine.Trim() }
  throw ('部署创建失败：' + $reason)
}

$depId = $createResp.data.deployment_id
Write-Host "部署已创建：$depId"

# 4. 等待终态（最多约 20 轮，每轮最长 60 秒）
$status = 0
for ($i = 0; $i -lt 20; $i++) {
  $waitOutFile = Join-Path $src 'wait-out.json'
  $waitErrFile = Join-Path $src 'wait-err.log'
  $prevEap = $ErrorActionPreference
  $ErrorActionPreference = 'Continue'
  & $cli deployments wait --deployment-id $depId 1> $waitOutFile 2> $waitErrFile
  $waitExit = $LASTEXITCODE
  $ErrorActionPreference = $prevEap

  $waitLines = @()
  $waitLines += Get-Content $waitOutFile -Encoding UTF8 -ErrorAction SilentlyContinue
  $waitLines += Get-Content $waitErrFile -Encoding UTF8 -ErrorAction SilentlyContinue
  $waitLine = $waitLines | Where-Object { $_ -and $_.Trim().StartsWith('{') } | Select-Object -Last 1
  if (-not $waitLine) { throw "等待部署状态失败（退出码 $waitExit）" }

  $waitResp = $waitLine | ConvertFrom-Json
  if (-not $waitResp.data -or -not $waitResp.data.deployment) {
    throw ('等待部署状态失败：' + $waitLine.Trim())
  }
  $status = $waitResp.data.deployment.status

  if ($status -eq 9) { break }
  if ($status -eq 10) { throw "部署失败（状态码 10），可用 logs 命令排查：$depId" }
  if ($status -eq 11) { throw "部署已取消（状态码 11）：$depId" }
  Write-Host "部署进行中（状态码 $status），继续等待..."
}

# 5. 清理临时目录并汇报
if ($src -and (Test-Path $src)) { Remove-Item -LiteralPath $src -Recurse -Force -ErrorAction SilentlyContinue }

$url = "https://$SiteId.traesite.cn"
if ($status -eq 9) {
  Write-Host ''
  Write-Host '部署成功'
  Write-Host "站点地址：$url"
  Write-Host "部署 ID：$depId"
  Write-Host '提示：浏览器可能缓存旧文件，建议 Ctrl+F5 强制刷新。'
} else {
  throw "部署仍未完成（最后状态码 $status），请稍后查看：$url"
}
