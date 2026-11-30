@echo off
REM One-time setup and deploy for Magic Sheets (Windows). Double-click or run in this folder.
cd /d "%~dp0"
echo === 1/5 Installing tools ===
call npm install || goto :err
echo === 2/5 Checking your Neon database and creating tables ===
call npm run check-db || goto :err
echo === 3/5 Signing in to Cloudflare (a browser window opens) ===
call npx wrangler login || goto :err
echo === 4/5 Saving secrets on Cloudflare ===
for /f "tokens=1,* delims==" %%a in ('findstr /b "DATABASE_URL" .dev.vars') do set DBURL=%%~b
echo %DBURL%| call npx wrangler secret put DATABASE_URL || goto :err
echo Choose your admin password (at least 8 characters):
call npx wrangler secret put ADMIN_PASSWORD || goto :err
echo === 5/5 Publishing ===
call npx wrangler deploy || goto :err
echo.
echo Done! Open the address shown above. Your secret admin page address is in ADMIN-ADDRESS.txt
pause
exit /b 0
:err
echo Something went wrong - see the message above.
pause
exit /b 1
