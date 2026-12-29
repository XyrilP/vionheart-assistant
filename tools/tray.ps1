Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing

$toolsDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$serverPath = Join-Path $toolsDir "server.cjs"
$iconPath = Join-Path $toolsDir "vionheart-book.ico"
$bridgeIcon = [System.Drawing.Icon]::new($iconPath)
$token = if ($env:DEVIN_BRIDGE_TOKEN) { $env:DEVIN_BRIDGE_TOKEN } else { "db7f2a91-4c1e-4f0a-9b3d-2e8c5a6f1d04" }
$port = if ($env:DEVIN_BRIDGE_PORT) { [int]$env:DEVIN_BRIDGE_PORT } else { 7331 }

$script:server = $null

function Start-BridgeServer {
	if ($script:server -and -not $script:server.HasExited) { return }
	$script:server = Start-Process -FilePath "node.exe" `
		-ArgumentList "`"$serverPath`"" `
		-WorkingDirectory $toolsDir `
		-WindowStyle Hidden `
		-PassThru
}

function Get-BridgeHealth {
	try {
		$headers = @{ "x-devin-token" = $token }
		return Invoke-RestMethod -Uri "http://127.0.0.1:$port/health" -Headers $headers -TimeoutSec 3
	}
	catch {
		return $null
	}
}

Start-BridgeServer

$notifyIcon = New-Object System.Windows.Forms.NotifyIcon
$notifyIcon.Text = "Vionheart Assistant - starting"
$notifyIcon.Visible = $true
$notifyIcon.Icon = $bridgeIcon

$contextMenu = New-Object System.Windows.Forms.ContextMenuStrip

$statusItem = New-Object System.Windows.Forms.ToolStripMenuItem
$statusItem.Text = "Starting..."
$statusItem.Enabled = $false
$contextMenu.Items.Add($statusItem) | Out-Null

$contextMenu.Items.Add((New-Object System.Windows.Forms.ToolStripSeparator)) | Out-Null

$openItem = New-Object System.Windows.Forms.ToolStripMenuItem
$openItem.Text = "Open health status"
$openItem.Add_Click({
	Start-Process "http://127.0.0.1:$port/health"
}) | Out-Null
$contextMenu.Items.Add($openItem) | Out-Null

$restartItem = New-Object System.Windows.Forms.ToolStripMenuItem
$restartItem.Text = "Restart bridge server"
$restartItem.Add_Click({
	if ($script:server -and -not $script:server.HasExited) {
		Stop-Process -Id $script:server.Id -Force
	}
	Start-BridgeServer
}) | Out-Null
$contextMenu.Items.Add($restartItem) | Out-Null

$quitItem = New-Object System.Windows.Forms.ToolStripMenuItem
$quitItem.Text = "Quit"
$quitItem.Add_Click({
	if ($script:server -and -not $script:server.HasExited) {
		Stop-Process -Id $script:server.Id -Force
	}
	$notifyIcon.Visible = $false
	$notifyIcon.Dispose()
	[System.Windows.Forms.Application]::Exit()
}) | Out-Null
$contextMenu.Items.Add($quitItem) | Out-Null

$notifyIcon.ContextMenuStrip = $contextMenu
$notifyIcon.Add_DoubleClick({
	Start-Process "http://127.0.0.1:$port/health"
})

$timer = New-Object System.Windows.Forms.Timer
$timer.Interval = 10000
$timer.Add_Tick({
	$health = Get-BridgeHealth
	if ($health) {
		$connection = if ($health.foundryConnected) { "Foundry connected" } else { "Foundry waiting" }
		$statusItem.Text = "$connection - $($health.queued) queued"
		$notifyIcon.Text = "Vionheart Assistant - $connection"
	}
	else {
		$statusItem.Text = "Server unavailable"
		$notifyIcon.Text = "Vionheart Assistant - server unavailable"
	}
})
$timer.Start()

$applicationContext = New-Object System.Windows.Forms.ApplicationContext
[System.Windows.Forms.Application]::Run($applicationContext)
