<p align="center">
  <img src="https://raw.githubusercontent.com/Lanshuns/Qwacky/main/assets/icons/qwacky-logo-256.png" alt="Qwacky logo" height="128">
</p>

<h1 align="center">Qwacky</h1>

<p align="center">A home for your DuckDuckGo <b>@duck.com</b> addresses. Generate, organise and send from them, right in your browser.</p>

<p align="center">
  <a href="https://chromewebstore.google.com/detail/qwacky/kieehbhdbincplacegpjdkoglfakboeo"><picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/Lanshuns/Qwacky/store-cards/chromium-dark.svg">
    <img src="https://raw.githubusercontent.com/Lanshuns/Qwacky/store-cards/chromium-light.svg" alt="Add Qwacky to Chrome, Edge, Brave and other Chromium browsers from the Chrome Web Store" width="560">
  </picture></a>
</p>

<p align="center">
  <a href="https://addons.mozilla.org/en-US/firefox/addon/qwacky/"><picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/Lanshuns/Qwacky/store-cards/firefox-dark.svg">
    <img src="https://raw.githubusercontent.com/Lanshuns/Qwacky/store-cards/firefox-light.svg" alt="Add Qwacky to Firefox, LibreWolf, Zen, Waterfox and other Firefox-based browsers, desktop and Android, from Firefox Add-ons" width="560">
  </picture></a>
</p>

<p align="center">
<a href="#why-qwacky">Why&nbsp;Qwacky?</a>&nbsp;&nbsp;&bull;&nbsp;&nbsp;<a href="#features">Features</a>&nbsp;&nbsp;&bull;&nbsp;&nbsp;<a href="#privacy">Privacy</a>&nbsp;&nbsp;&bull;&nbsp;&nbsp;<a href="#install-manually">Install</a>&nbsp;&nbsp;&bull;&nbsp;&nbsp;<a href="#development">Development</a>&nbsp;&nbsp;&bull;&nbsp;&nbsp;<a href="#support-the-project">Support</a>
</p>

<p align="center">
  <img src="https://raw.githubusercontent.com/Lanshuns/Qwacky/main/assets/images/banner.webp" alt="The Qwacky popup: the Home tab with stats, the address history with tags, and the Send tab" width="720">
</p>

# Why Qwacky?

[DuckDuckGo Email Protection](https://duckduckgo.com/email) gives you private @duck.com addresses that forward to your real inbox with email trackers removed. Qwacky is a dedicated home for those addresses.

The DuckDuckGo extension treats an alias as something you generate and forget. Qwacky treats it as something you manage: a searchable history with notes and tags, send addresses with their own history, several Duck accounts side by side, autofill from the right-click menu or a keyboard shortcut, light and dark themes, backups and sync, and usage statistics computed on your device. It asks for one host permission, runs no analytics, and does nothing else.

# Features
- **Private @duck.com addresses:** generate a fresh alias from the popup, the right-click menu or a keyboard shortcut
- **A home for every alias:** searchable history with notes, tags, grouping and filtering, plus a paste box to bring in addresses you already have
- **Turn addresses on or off:** stop emails to an address without deleting it, including addresses made outside Qwacky
- **Nothing lost by accident:** removed addresses wait in a trash bin for 30 days before they are cleared
- **Send privately:** turn any recipient into a send address so your real one stays hidden
- **Multiple accounts:** manage and switch between colour-coded Duck accounts in one place
- **Your numbers, on your device:** usage statistics with nothing sent anywhere
- **Your data, portable:** cross-device sync, plus backup and restore
- **Your call:** turn history off and new addresses are not stored, compact mode, light and dark themes
- **And more on the way**

# Privacy
<a name="browser-specific-permission-handling-and-limitations"></a>

- Talks only to DuckDuckGo, and to your browser's sync if you turn it on
- Everything is stored on your device, with no servers, analytics or tracking
- Autofill permissions are optional and off until you enable them
- Open source, so every claim here can be checked

Read the full [privacy policy](PRIVACY.md) for what is stored and why each permission is needed.

# Install manually

Every [release](https://github.com/Lanshuns/Qwacky/releases) on GitHub includes both builds, if you'd rather not use a store or need a specific version.

**Chrome, Edge, Brave and other Chromium browsers**
1. Download `chrome-vX.Y.Z.zip` from the release and unzip it
2. Open your extensions page (`chrome://extensions`, or `edge://extensions` in Edge) and turn on **Developer mode**
3. Click **Load unpacked** and pick the unzipped folder

A build loaded this way doesn't update itself, so check Releases for new versions.

**Firefox**
1. Download `firefox-vX.Y.Z.xpi` from the release, it's signed by Mozilla
2. Open `about:addons`, click the gear icon and choose **Install Add-on From File...**
3. Pick the downloaded file

# Development

Requires Node.js 18 or newer.

```bash
git clone https://github.com/Lanshuns/Qwacky.git
cd Qwacky
npm install
npm run dev            # Chrome, watches into dist_chrome/
npm run dev:firefox    # Firefox, watches into dist_firefox/
npm run build          # production build (build:firefox for Firefox)
```

Load `dist_chrome/` with "Load unpacked" in `chrome://extensions/`, or load `dist_firefox/manifest.json` from `about:debugging` > This Firefox > "Load Temporary Add-on".

# Support the project
<a name="-support-the-project"></a>

- **Star the repository** on GitHub, it helps others discover the project
- **Leave a review** on the [Chrome Web Store](https://chromewebstore.google.com/detail/qwacky/kieehbhdbincplacegpjdkoglfakboeo/reviews) or [Firefox Add-ons](https://addons.mozilla.org/en-US/firefox/addon/qwacky/reviews/), it makes a big difference
- **Donate via cryptocurrency:**

| Currency | Address |
|----------|---------|
| **Bitcoin (BTC)** | `bc1qmmwwsn4cvpsx39sf53qsqcjyjzsqp90lus365w` |
| **Ethereum (ETH)** | `0x08658772EeC32e72456048Be5D5a52bd3bcb01bc` |
| **Litecoin (LTC)** | `LKYDeJWeo3kMG1TbY4cqSi87wFeR6YUXP2` |
| **USDT (TRON/TRX)** | `TAhdRW3nJxinWjrdYfSWB31RdjRkQKvkEq` |
| **USDT (BEP-20)** | `0x08658772EeC32e72456048Be5D5a52bd3bcb01bc` |

> If you'd like to be recognized for your donation, feel free to [open an issue](https://github.com/Lanshuns/Qwacky/issues/new) with your name and transaction ID, and I'll add you to the supporters list!

# Acknowledgments

This project is a derivative work based on DuckDuckGo's Email Protection service, which is licensed under the Apache License 2.0. The original work's copyright notice:

Copyright (c) 2010-2021 Duck Duck Go, Inc.

For the full license text, see [APACHE-LICENSE](https://github.com/duckduckgo/duckduckgo-privacy-extension/blob/main/LICENSE.md).
