# CheckFirst — Is this Solana coin safe?

A safety checker for Solana tokens, built for **beginners**. Paste a token address (CA) and get one straight answer — **SAFE**, **BE CAREFUL**, or **RISKY** — with the reasons in plain English, no trader jargon.

Live demo: **https://akbar9696.github.io/checkfirst-solana-safety/**

Demo video: **https://www.youtube.com/watch?v=CEevHuh0AkI** (1:06, English narration)

Try it: `?ca=JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN` (Jupiter) or `?ca=6p6xgHyF7AeE6TZkSmFsko444wqoP15icUSqi2jfGiPN` (OFFICIAL TRUMP)

## What it checks

| Check | Plain-English question |
|---|---|
| Mint authority | Can the creators print more coins? |
| Freeze authority | Can someone freeze your coins? |
| Biggest wallet | Does one wallet own a scary share? |
| Top 10 wallets | Do very few people hold most of it? |
| Liquidity | Is there enough money backing it to sell? |
| Pool age | Is it brand new, or has it survived a while? |
| Sell tax | Is there a hidden fee when you sell? |
| Safety flags | What do independent scanners warn about? |

Plus a **Learn** section: the 4 most common Solana scams (rug pull, honeypot, copycat, money printer) and how to spot each in 30 seconds.

## Screenshots

![Home](screenshots/home.png)
![Jupiter check — SAFE](screenshots/check-jup.png)
![OFFICIAL TRUMP check — RISKY](screenshots/check-trump.png)

## How CoinGecko API is used

All market data comes from the **CoinGecko API** (onchain endpoints):

- `GET /onchain/networks/solana/tokens/{address}` — token name, symbol, price, market cap, fully diluted value.
- `GET /onchain/networks/solana/tokens/{address}/pools` — top pool liquidity (USD) and pool creation date, used for the liquidity and pool-age checks.

**Two modes:**

- **Without a key (default):** the app calls the free public endpoints at `api.geckoterminal.com` (CoinGecko's onchain terminal, same data shape). This is how the live demo works — no setup needed.
- **With a key (optional):** paste a CoinGecko API key in Settings and the app calls `pro-api.coingecko.com` instead, with the `x-cg-pro-api-key` header. The key is stored only in your browser (localStorage) and never leaves your device except to CoinGecko.

Safety data (mint/freeze authority, top holders, risk flags) comes from RugCheck, and every result screen shows its sources. Data by **CoinGecko API**.

## How Solana is used

CheckFirst is a Solana-native tool: it reads live on-chain facts about Solana tokens — mint/freeze authority status, holder distribution, and pool liquidity on Solana DEXs — and turns them into a safety verdict a first-time buyer can act on. It never moves funds and never asks for a wallet connection.

## Run it locally

No build step, no dependencies — just static files.

```bash
# any static server works, e.g.:
python3 -m http.server 8000
# then open http://localhost:8000
```

Optional: copy `.env.example` to `.env` if your local tooling needs a CoinGecko key. The web app itself never reads `.env` — a key is entered in the app's Settings box instead. **Never commit a real API key.**

## Tech

Vanilla HTML + CSS + JavaScript, mobile-first, single page. No framework, no tracking, no wallet connection. Recent checks are stored only in your browser (localStorage).

## Verdict rules

- **RISKY** — a hard danger: mint or freeze switch still on, one wallet owns 50%+, or almost no liquidity backing the coin.
- **BE CAREFUL** — warning signs but no single disaster: concentrated holders, thin liquidity, or a very new pool.
- **SAFE** — nothing dangerous showed up. No checker can guarantee a coin, so the app says that too.

If a data source is unreachable, the app says so honestly instead of inventing numbers.

## Disclaimer

CheckFirst is a learning tool, not financial advice. Always do your own research before buying anything.

## License

MIT
