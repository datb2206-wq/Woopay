# Woopay — Virtual Card Issuance & Crypto Payment Platform (demo)

A single-file web app prototype for issuing and managing virtual Mastercard/Visa cards, funded with USDT or bank transfer. Runs entirely in the browser with sample (mock) data — no backend, nothing is sent anywhere.

## Run
Open `index.html` in any modern browser, or serve the folder:

```bash
npx serve .
```

Demo login is pre-filled — click **Sign in**, then drag the slider to pass the verification step.

## Features
- 3 languages: English, Русский, 中文 (remembered between visits)
- Auth: sign in / register, remember me, forgot password, slider human verification
- Overview: available balance, monthly spend, USDT deposit (TRC20/ERC20/BEP20), bank transfer with payment proof + transaction ID, withdrawal, daily spend trend (7/14/30/90D), all-time totals, sub-wallet cards with top-up / transfer out
- Card application: Prepaid (black) vs Direct Debit (blue), BIN list with network, currency, region, fees, supported platforms, order flow with fee calculation
- My cards, card groups, transaction history (filters, copy CSV), card details (reveal number/CVV), OTP/3DS codes with countdown
- VCC wallet: wallet transactions, deposit records, withdrawal records
- User center: security toggles, change password, devices, KYC, account settings
- Sub-account management: permissions, allocate / recall balance
- Developer: API keys, IP whitelist, webhooks with test delivery, API docs
- Reminder center, global search (card number, BIN, transaction), notifications, official channel
- Responsive layout (collapsible sidebar on desktop, drawer on mobile), light/dark aware

> All addresses, bank details, cards and transactions are fictitious sample data.
