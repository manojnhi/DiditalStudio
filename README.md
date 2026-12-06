# Shop-PC

Passport Photo Tool + WhatsApp Print + Scan Bridge + offline phone sender.

## Windows build (GitHub)
1. Repo > **Actions** > **Build Shop-PC (Windows EXE)** > **Run workflow**
2. When it is green, open the run > **Artifacts** > download `Shop-PC-Windows.zip`
3. Extract anywhere on the shop PC, double-click **Shop-PC.exe**

The zip already contains Python, all packages and the background-removal model - no install, works offline.
Windows Firewall may ask about `python.exe` the first time: click **Allow** (Private networks) - needed for the phone QR upload.

## Secrets (never commit)
`shop-qr-keys.json` and `offline-token.txt` are private. They are in `.gitignore`.
Copy your own `shop-qr-keys.json` next to `Shop-PC.exe` on the shop PC; `offline-token.txt` is created automatically.
