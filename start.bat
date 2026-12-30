@echo off
setlocal
pushd "%~dp0" || exit /b 1
set PYTHONUTF8=1
py -3 -c "import sys; sys.exit(sys.version_info < (3,11))" >nul 2>&1
if not errorlevel 1 (
  py -3 start.py
) else (
  python start.py
)
set "result=%errorlevel%"
if not "%result%"=="0" (
  echo Check that Python 3.11 or newer is installed and available on PATH.
  pause
)
popd
exit /b %result%
