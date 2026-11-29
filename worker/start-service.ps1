# Turnstile siteverify 服务（本机常驻）
#
# 用途：dolphin.gn0.cc 下载页的 Cloudflare Turnstile 后端校验。
#       没有 Cloudflare 账号也能用——Node 起本地 HTTP 服务，
#       cloudflared quick tunnel 把它暴露成一个公网 https 地址。
#
# 启动：双击本文件，或在计划任务里用
#       powershell.exe -NoProfile -ExecutionPolicy Bypass -File "<本文件路径>"
#
# 约束：quick tunnel 的地址每次重启都会变（形如 https://xxx-yyy-zzz.trycloudflare.com），
#       变了之后要把新地址填进 publish\teto-site\index.html 的 VERIFY_ENDPOINTS 再推一次。
#       secret 不写在这里，从 %LOCALAPPDATA%\DolphinCraftLauncher\turnstile.secret 读。

$ErrorActionPreference = 'Stop'
$root = "C:\Users\jungu\Documents\deepseek-harness\default-workspace\publish\teto-site\worker"
$node = "C:\Program Files\nodejs\node.exe"
$cf = Join-Path $root "cloudflared.exe"
$secretFile = Join-Path $env:LOCALAPPDATA "DolphinCraftLauncher\turnstile.secret"
$log = Join-Path $root "service.log"

function Log($m) { "[{0}] {1}" -f (Get-Date -Format "yyyy-MM-dd HH:mm:ss"), $m | Add-Content -Path $log -Encoding UTF8 }

if (-not (Test-Path $secretFile)) { Log "缺少 secret 文件：$secretFile"; exit 1 }
$env:TURNSTILE_SECRET = (Get-Content $secretFile -Raw -Encoding UTF8).Trim()
$env:PORT = "8799"

# 已在跑就不重复起
$already = (Get-NetTCPConnection -LocalPort 8799 -State Listen -ErrorAction SilentlyContinue)
if (-not $already) {
  Start-Process -FilePath $node -ArgumentList (Join-Path $root "local-server.js") `
    -WorkingDirectory $root -WindowStyle Hidden `
    -RedirectStandardOutput (Join-Path $root "srv.out.log") `
    -RedirectStandardError  (Join-Path $root "srv.err.log")
  Log "已启动 siteverify (node, :8799)"
  Start-Sleep -Seconds 2
} else { Log "siteverify 已在监听 8799，跳过" }

# 等隧道地址
$tunnelLog = Join-Path $root "tunnel.err.log"
$url = $null
for ($i = 0; $i -lt 3; $i++) {
  if (Test-Path $tunnelLog) {
    $t = Get-Content $tunnelLog -Raw -ErrorAction SilentlyContinue
    $m = [regex]::Match($t, "https://[a-z0-9-]+\.trycloudflare\.com")
    if ($m.Success) { $url = $m.Value; break }
  }
  Start-Sleep -Seconds 2
}

$running = $false
if ($url) {
  try { $null = Invoke-WebRequest $url -Method Options -TimeoutSec 15 -UseBasicParsing; $running = $true } catch { $running = $false }
}

if (-not $running) {
  Start-Process -FilePath $cf -ArgumentList @("tunnel", "--url", "http://127.0.0.1:8799", "--no-autoupdate") `
    -WindowStyle Hidden -RedirectStandardOutput (Join-Path $root "tunnel.out.log") `
    -RedirectStandardError (Join-Path $root "tunnel.err.log")
  Log "已启动 cloudflared tunnel"
  for ($i = 0; $i -lt 40; $i++) {
    Start-Sleep -Seconds 2
    $t = Get-Content $tunnelLog -Raw -ErrorAction SilentlyContinue
    $m = [regex]::Match($t, "https://[a-z0-9-]+\.trycloudflare\.com")
    if ($m.Success) { $url = $m.Value; break }
  }
}

if (-not $url) { Log "隧道没拿到地址，检查 tunnel.err.log"; exit 1 }
Log "公网地址 = $url"
Write-Host "Turnstile 后端已就绪：$url"
