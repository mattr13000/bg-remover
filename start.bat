@echo off
rem bg-remover: start a local server and open the tool (Windows)
cd /d "%~dp0"
where py >nul 2>nul
if %errorlevel%==0 (
  py -3 serve.py %*
  goto :end
)
where python >nul 2>nul
if %errorlevel%==0 (
  python serve.py %*
  goto :end
)
echo Python 3 not found: https://www.python.org/downloads/
pause
exit /b 1
:end
if errorlevel 1 pause
