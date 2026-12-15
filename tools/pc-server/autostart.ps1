#requires -Version 5.1
param([switch]$Disable)
Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
$taskName = 'TykhoVdoma-PC-Server'
. (Join-Path $PSScriptRoot 'common.ps1')
try {
    $identity = [Security.Principal.WindowsIdentity]::GetCurrent()
    $existing = Get-ScheduledTask -TaskName $taskName -TaskPath '\' -ErrorAction SilentlyContinue
    if ($existing) {
        $principalId = $existing.Principal.UserId
        $sid = if ($principalId -match '^S-1-') { [Security.Principal.SecurityIdentifier]::new($principalId) } else {
            [Security.Principal.NTAccount]::new($principalId).Translate([Security.Principal.SecurityIdentifier])
        }
        $actions = @($existing.Actions)
        if ($sid.Value -ne $identity.User.Value -or $actions.Count -ne 1 -or
            $actions[0].Arguments -notmatch '(?i)-File\s+"[^"]+[\/]start\.ps1"\s*$' -or
            $existing.Description -ne 'Starts the Tykho Vdoma local game server at Windows sign-in.') {
            throw 'The existing scheduled task does not belong to this PC-server setup and was left untouched.'
        }
    }
    if ($Disable) {
        if ($existing) {
            Disable-ScheduledTask -TaskName $taskName -TaskPath '\' | Out-Null
            Write-Host 'Автозапуск вимкнено. Якщо сервер зараз працює, зупиніть його вікно через Ctrl+C.'
        } else { Write-Host 'Автозапуск ще не налаштовано.' }
        exit 0
    }

    Assert-PcPrivateEnv (Join-Path $PSScriptRoot '.env')
    $account = $identity.Name
    $powershell = Join-Path $PSHOME 'powershell.exe'
    if (-not (Test-Path -LiteralPath $powershell -PathType Leaf)) {
        $powershell = Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'
    }
    $script = Join-Path $PSScriptRoot 'start.ps1'
    $action = New-ScheduledTaskAction -Execute $powershell -Argument ('-NoLogo -NoProfile -ExecutionPolicy RemoteSigned -File "' + $script + '"') -WorkingDirectory $PSScriptRoot
    $trigger = New-ScheduledTaskTrigger -AtLogOn -User $account
    $principal = New-ScheduledTaskPrincipal -UserId $account -LogonType Interactive -RunLevel Limited
    $settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -RestartCount 20 -RestartInterval (New-TimeSpan -Minutes 1) -ExecutionTimeLimit ([TimeSpan]::Zero) -MultipleInstances IgnoreNew -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries
    Register-ScheduledTask -TaskName $taskName -TaskPath '\' -Action $action -Trigger $trigger -Principal $principal -Settings $settings -Description 'Starts the Tykho Vdoma local game server at Windows sign-in.' -Force | Out-Null
    Write-Host 'Автозапуск налаштовано. Сервер стартуватиме після входу до Windows.'
    Write-Host 'Після збою Планувальник спробує запустити сервер знову через 1 хвилину, до 20 разів.'
    Write-Host 'Зараз сервер не запускався: для запуску без повторного входу відкрийте start.ps1.'
} catch {
    Write-Host ('Не вдалося налаштувати Планувальник: ' + $_.Exception.Message) -ForegroundColor Red
    exit 1
}
