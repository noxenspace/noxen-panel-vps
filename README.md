# Panel

A self-hosted proxy and subscription panel in a single Node.js file (`server.js`). One main server holds your configs, plans, passwords and usage; extra locations can run the same file.

Highlights: configs with data limit, expiry, IP limit and traffic multiplier · reusable **Plans** (create a config by typing only a name) · groups with one subscription link · upload/download usage per config · password change from the panel · memory guard that keeps RAM low · quiet logging by default.

## Install on a VPS (one command)

1. Upload this folder to a **public** GitHub repository.
2. On your VPS, as root, run (replace the link with your repository):

```bash
git clone https://github.com/YOU/REPO /root/panel && bash /root/panel/install.sh
```

No git on the VPS? Use this instead:

```bash
bash <(curl -fsSL https://raw.githubusercontent.com/YOU/REPO/main/install.sh) --repo https://github.com/YOU/REPO
```

3. When it finishes it prints your panel link and password. Open the link and log in. That's all: no setup code, no `.env` to edit.

The installer installs Node.js, creates the service (starts on boot, restarts on crash), writes the `.env` for you with a random password, and opens the port in `ufw` or `firewalld` if one is running. Cloud providers may also need the port opened in their web firewall.

Options (all optional): `--port 2053`, `--path mypanel`, `--domain vpn.example.com`.
Re-running the installer updates `server.js` and keeps your data, password and settings.

## Xbox DNS portal (smart DNS)

Lets customers use this server as the DNS of their Xbox (or any console). Turn it on with `sudo bash install.sh --dns` (or the **DNS** tab in the panel, or `DNS_PORTAL=true` in `.env`).

How it works
1. In the panel, open the **DNS** tab: it shows the DNS address and the allowed IPs.
2. Each config has a **DNS** button that copies a private page link (`http://YOUR-IP:8080/dns/<config id>`). Send it to the customer.
3. The customer opens it on the same Wi-Fi as the console, taps **Use this IP**, then enters the shown DNS address as primary and secondary DNS on the Xbox (Settings > General > Network settings > Advanced settings > DNS settings > Manual).
4. Only saved IPs are answered. Names in the smart-domain list (Xbox Live by default, editable) resolve to this server and are relayed over HTTPS/HTTP; every other name is forwarded to normal DNS (1.1.1.1 / 8.8.8.8).

Good to know
- It is **never an open resolver**: IPs that are not saved get no answer at all.
- An IP is tied to its config: if the config expires, is disabled or used up, its DNS access pauses. Each config can save a few IPs (default 2, set per config or per plan); saving a new one replaces the oldest, so a changing home IP never gets stuck.
- Needs ports **53 (UDP and TCP), 80 and 443** free on the VPS and open in your provider's firewall. It cannot run on hosts that give you a single port (Wispbyte, Bot-Hosting, Replit...).
- Only the listed domains pass through this server. Game downloads and multiplayer traffic go directly, so server bandwidth use stays small. Whether a region lock is lifted depends on where your server is.
- Use it only where the service terms allow it.

## Docker

```bash
cp .env.example .env     # optional
docker compose up -d --build
# open http://YOUR-IP:8080/panel and create the password on first visit
```

Data is stored in `./data`. Back that folder up.

## Run by hand

```bash
npm install --omit=dev
./start.sh               # loads .env if present, then runs node server.js
```

## Settings

All optional. Put them in `.env` (see `.env.example`).

| Variable | What it does |
|---|---|
| `PORT` | Port to listen on (default 8080). |
| `PANEL_PATH` | Panel address path (default `panel`). |
| `AUTO_SETUP=primary` | Skip the first-visit setup page and run as the main server (the installer sets this). |
| `PANEL_PASSWORD` | Set the password from here (8+ chars). A password changed in the panel is kept after restarts unless this value changes. |
| `SETUP_KEY` | Extra key required on the first-visit page. |
| `DOMAIN` | Domain used in generated links. |
| `TRUST_PROXY=true` | Use when nginx, Caddy or Cloudflare is in front. |
| `BK_DATA_DIR` | Data folder (default `./data`). |
| `UUID`, `SUB_TOKEN` | Keep the same default config and subscription token if data is wiped. |
| `LOG_LEVEL` | Default is quiet. `info` shows normal output, `silent` also hides warnings. |
| `KEEP_ENGINE_LOGS=true` | Keep sing-box / Xray log files (off by default). |
| `MEM_LIMIT_MB` | Memory budget for the memory guard (default 256). |
| `ENABLE_REALITY`, `ENABLE_VLESS_GRPC`, `ENABLE_HYSTERIA2`, `ENABLE_TUIC`, `ENABLE_SS`, `ENABLE_WIREGUARD` | Turn on protocols that need the sing-box / Xray engine. The panel downloads the engine on first use, so the server needs internet access. |
| `PANEL_MAX_CONNS`, `PANEL_MAX_CONNS_PER_CONFIG` | Connection caps (old `NOXEN_*` names still work). |

## About logging

- No access or request log files are written. The console shows only errors, warnings and the panel address.
- The sing-box and Xray engines discard their logs unless you set `KEEP_ENGINE_LOGS=true`.
- The panel keeps the IPs of current connections in memory only (needed for the IP limit) and a short activity list of at most 200 entries, which is lost on restart.
- Usage totals per config (and per hour) are stored in the data folder. That is how quotas work.
- Your hosting provider, reverse proxy or firewall may keep their own logs.

## Security tips

- Use a long panel password, set `SETUP_KEY` before first start on a public IP, and put a custom `PANEL_PATH` in `.env`.
- Put the panel behind HTTPS (Caddy or nginx with a certificate) and set `TRUST_PROXY=true`.
- Back up the `data` folder. It holds all configs and the password hash.

## Caddy example (HTTPS in front)

```
vpn.example.com {
    reverse_proxy 127.0.0.1:8080
}
```

Then set `DOMAIN=vpn.example.com` and `TRUST_PROXY=true`.

## Files kept under old names

For compatibility with existing installs and backups, some internal names were left as they were: the data file `noxen.json`, backup file names, the `x-noxen-relay` header used by Cloudflare relays, and the old `NOXEN_*` environment names (as fallbacks).

## Uninstall

```bash
sudo bash deploy/uninstall.sh          # keeps your data
sudo bash deploy/uninstall.sh --purge  # deletes everything
```
