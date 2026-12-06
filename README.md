# Shop PC

One Windows app with all tools: Passport Photo Maker, ID & Document Scanner (WhatsApp Print),
Photo & Document Studio, PDF & Image Editor, Application Letter Generator, Phone Sender page.
Scanner bridge, background remover and phone-upload servers start automatically inside the app.

## Get the Setup.exe (GitHub)
1. Repo > **Actions** > **Build Shop PC Setup (Windows)** > **Run workflow**
2. When the run is green: open it > **Artifacts** > download **Shop-PC-Setup** (zip) > extract > `Shop-PC-Setup.exe`
3. Run `Shop-PC-Setup.exe` on the shop PC. A normal install wizard opens (no admin rights needed); it creates a Desktop and Start Menu shortcut.

Python, all packages and the background-removal model are inside the installer - no internet needed.
Windows Firewall may ask about `python.exe` the first time: click **Allow** (Private networks), needed for phone QR upload.
Windows SmartScreen may say "unknown publisher" (the app is not code-signed): More info > Run anyway.

## Your private keys (never commit)
`shop-qr-keys.json` and `offline-token.txt` are private (see `.gitignore`).
In the app: menu **App > Open data folder** - put your own `shop-qr-keys.json` there, then **Restart services**.
These files stay there when the app is updated.

## Folder layout
- `*.html`, `scan-bridge.ps1`, `bg_server.py`, `vendor/` - the tools (unchanged logic)
- `app/` - the Electron shell (window, menu, starts/stops the servers)
- `.github/workflows/build-exe.yml` - builds and tests everything on GitHub

## Using the app
- **Home**: tool cards, service status, phone-upload address (copy and share), data folder.
- **Left menu**: Ctrl+H Home, Ctrl+1 to Ctrl+6 the tools, Ctrl+R reload tool, Alt+Left back, Ctrl+plus/minus zoom.
- **Settings**: Appearance (System / Light / Dark; also the sun/moon button in the top bar and menu View > Theme), start with Windows, keep running in the tray when the window is closed, reopen last tool.
- **Tray icon**: open, restart services, quit. Services restart by themselves if one stops unexpectedly.
- Logs: menu **App > Open logs folder** (`app.log`, `bg-server.log`, `scan-bridge.log`).
