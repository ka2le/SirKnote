$ErrorActionPreference='Stop'
$root='E:/Codex/AIChat/website-notes-version/verification/parity'
$lease=$null
try {
 try { $lease=[IO.File]::Open('E:/Codex/App UI Reference/.emulator-capture.lock','OpenOrCreate','ReadWrite','None') } catch { Set-Content "$root/lease-status.txt" ("BUSY: " + $_.Exception.ToString()); exit 3 }
 if (Test-Path "$root/stop-capture") { Remove-Item -LiteralPath "$root/stop-capture" }; Set-Content "$root/lease-status.txt" "OWNED $PID"; Write-Output "Sir Knote exclusive capture lease acquired"
 $avd="$root/avd"
 New-Item -ItemType Directory -Force "$avd/SirKnoteParity.avd" | Out-Null
 $config=Get-Content 'E:/Codex/AIChat/.tools/contextual-avd/Contextual.avd/config.ini' -Raw
 $config.Replace('Contextual','SirKnoteParity') | Set-Content "$avd/SirKnoteParity.avd/config.ini"
 "avd.ini.encoding=UTF-8`npath=$avd/SirKnoteParity.avd`ntarget=android-36" | Set-Content "$avd/SirKnoteParity.ini"
 $env:ANDROID_AVD_HOME=$avd
 $emu=Start-Process 'C:/Users/kallek/AppData/Local/Android/Sdk/emulator/emulator.exe' -ArgumentList '-avd SirKnoteParity -port 5590 -no-window -no-audio -no-snapshot -gpu software -feature -Vulkan -memory 2048 -no-boot-anim' -WindowStyle Hidden -PassThru -RedirectStandardOutput "$root/emulator.log" -RedirectStandardError "$root/emulator-error.log"
 Set-Content "$root/emulator-owner.txt" "PID=$($emu.Id) serial=emulator-5590"
 while (!(Test-Path "$root/stop-capture")) { if ($emu.HasExited) { throw "Owned emulator exited with code $($emu.ExitCode)" }; Start-Sleep -Seconds 5 }
} finally {
 if ($emu -and !$emu.HasExited) { & 'C:/Users/kallek/AppData/Local/Android/Sdk/platform-tools/adb.exe' -s emulator-5590 emu kill; if (!$emu.WaitForExit(30000)) { Stop-Process -Id $emu.Id -ErrorAction SilentlyContinue; $emu.WaitForExit() } }
 if ($lease) { $lease.Dispose() }
 if ($lease) { Set-Content "$root/lease-status.txt" 'RELEASED' }
}






