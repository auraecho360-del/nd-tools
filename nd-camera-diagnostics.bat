@echo off
setlocal EnableExtensions
title ND TOOLS - Camera Diagnostics
color 0B
echo ==========================================
echo      ND TOOLS - CAMERA DIAGNOSTICS
echo ==========================================
echo.
where adb >nul 2>nul
if errorlevel 1 (
  if exist "%~dp0platform-tools\adb.exe" (
    set "ADB=%~dp0platform-tools\adb.exe"
  ) else if exist "%~dp0adb.exe" (
    set "ADB=%~dp0adb.exe"
  ) else (
    echo ADB was not found.
    echo Install Android Platform Tools or place this BAT beside adb.exe.
    echo Download: https://developer.android.com/tools/releases/platform-tools
    pause
    exit /b 1
  )
) else (
  set "ADB=adb"
)
set "REPORT=%~dp0ND-Camera-Diagnostic-Report.txt"
echo Checking USB connection...
"%ADB%" devices
echo.
echo If your phone shows "unauthorized", unlock it and accept the USB debugging prompt.
echo.
"%ADB%" get-state >nul 2>nul
if errorlevel 1 (
  echo No authorized ADB device found. No changes were made to your phone.
  pause
  exit /b 1
)
(
 echo ND TOOLS - ANDROID CAMERA DIAGNOSTIC REPORT
 echo Generated: %DATE% %TIME%
 echo ==========================================
 echo.
 echo --- DEVICE MODEL ---
 "%ADB%" shell getprop ro.product.model
 echo.
 echo --- ANDROID VERSION ---
 "%ADB%" shell getprop ro.build.version.release
 echo.
 echo --- BUILD FINGERPRINT ---
 "%ADB%" shell getprop ro.build.fingerprint
 echo.
 echo --- CAMERA SERVICE SUMMARY ---
 "%ADB%" shell dumpsys media.camera
 echo.
 echo --- CAMERA-RELATED PROPERTIES ---
 "%ADB%" shell getprop ^| findstr /i "camera"
 echo.
 echo --- RECENT CAMERA LOG MESSAGES ---
 "%ADB%" logcat -d -t 2500 ^| findstr /i "camera cameraserver cameraHAL imgsensor seninf mtkcam sensor"
 echo.
 echo ==========================================
 echo END OF READ-ONLY REPORT
) > "%REPORT%"
echo.
echo Done. Report saved here:
echo "%REPORT%"
echo.
echo This tool only reads diagnostic information. It does not repair or modify firmware.
pause
endlocal
