# ᴵᴬᴹ ᴛʜᴇ᭄ᴋʜᴀɴ-ᴀɪ 🎭 — Custom WhatsApp Session Generator

Apni private WhatsApp **8-Digit Pair Code** aur **QR Code** session website jo `KHAN~...` `SESSION_ID` generate kar ke seedha user ke WhatsApp DM mein bhejti hai aur temporary files foran delete kar deti hai.

## Free Deploy Option 1: Render (Sab se Aasan)
1. Is folder ko apne GitHub account par ek naye repository mein upload karein.
2. [Render](https://render.com) par GitHub se login karein → **New + → Web Service** → apna repo select karein.
3. Plan **Free** select karein, Build Command `npm install`, Start Command `npm start`, aur **Create Web Service** dabayein.
4. 2 minute mein aap ka live URL (`https://your-name.onrender.com`) ready ho jayega!
5. **24/7 Awake rakhne ke liye:** Free [UptimeRobot](https://uptimerobot.com) par har 10 min mein `https://your-name.onrender.com/health` ping laga dein.

## Free Deploy Option 2: Hugging Face Spaces (Docker — Bina Credit Card)
1. [Hugging Face](https://huggingface.co/spaces) par **Create new Space** click karein.
2. Space SDK **Docker (Blank)** select karein.
3. Is folder ki saari files (`Dockerfile`, `package.json`, `index.js`, `public/index.html`) upload kar dein.
4. Automatically build ho kar port `7860` par live ho jayega!

## Free Deploy Option 3: Koyeb
1. [Koyeb](https://app.koyeb.com) par **Create Web Service → GitHub** select karein.
2. Free tier select karein aur deploy dabayein.

## Local Test (PC / Termux)
```bash
npm install
npm start
```
Browser mein kholein: `http://localhost:7860`
