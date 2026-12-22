# Auto-update & auto-restart KidtzStudio on Windows Server
# Tested auto-sync via GitHub
$proc = Start-Process python -ArgumentList "app.py" -PassThru -NoNewWindow

while ($true) {
    Start-Sleep -Seconds 30
    git fetch origin main 2>$null
    $local  = git rev-parse HEAD
    $remote = git rev-parse origin/main
    if ($local -ne $remote) {
        Write-Host "[AutoUpdate] Update ditemukan, merestart app.py..."
        if ($proc -and !$proc.HasExited) { Stop-Process -Id $proc.Id -Force }
        git pull origin main
        $proc = Start-Process python -ArgumentList "app.py" -PassThru -NoNewWindow
    }
}
