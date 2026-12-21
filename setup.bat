@echo off
setlocal
cd /d "%~dp0"
echo === CPA Study Assistant - Windows Setup ===
if not exist ".venv\Scripts\activate.bat" (
    echo Creating Python virtual environment...
    python -m venv .venv
    if errorlevel 1 (
        echo ERROR: Failed to create virtual environment. Make sure Python 3.10+ is on PATH.
        pause
        exit /b 1
    )
)
call ".venv\Scripts\activate.bat"
if errorlevel 1 (
    echo ERROR: Failed to activate virtual environment.
    pause
    exit /b 1
)
echo Upgrading pip...
python -m pip install --upgrade pip
if errorlevel 1 (
    echo ERROR: Failed to upgrade pip.
    pause
    exit /b 1
)
echo Installing backend dependencies...
pip install -r "backend\requirements.txt"
if errorlevel 1 (
    echo ERROR: Failed to install dependencies.
    pause
    exit /b 1
)

if not exist "backend\.env" (
    copy "backend\.env.example" "backend\.env" >nul
    echo Created backend\.env from template.
    echo Please open backend\.env and add your free GEMINI_API_KEY.
)

echo.
echo Setup complete! Run start.bat to launch the local server.
if /i not "%~1"=="--no-pause" pause
