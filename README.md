# NOXEN

Self-hosted proxy / subscription panel (single file server): configs with data limit, expiry, IP limit, subscription links, groups, plans, extra locations.

> The Xbox DNS (تحریم‌شکن ایکس‌باکس) is **not part of this panel any more**. It is a separate tool in the `noxen-dns` folder with its own install, login and data.

## Install on a VPS (one command)

```bash
bash install.sh --domain vpn.example.com
```

At the end it prints the link **by IP and by domain**, and the password:

```
  By IP:        http://1.2.3.4:8080/noxen
  By domain:    http://vpn.example.com:8080/noxen
  Password:     ...
```

- `--domain` : your domain (its A record must point to this server). It is used in the printed link and as the host / TLS name in the generated configs. TLS works badly on a bare IP, so use a domain.
- `--tls` (with `--domain`) : gets a **real Let's Encrypt certificate** and serves it on the panel port for **every protocol** (WS, gRPC, XHTTP, TCP...). Renews itself and is picked up without a restart. The domain's A record must point to the server and port 80 must be free while it is issued. Add `--port 443` to use the normal HTTPS port (`https://vpn.example.com/noxen`). With a real certificate the links no longer need `allowInsecure`.
- `--email you@example.com` : optional, for certificate expiry notices.
- `--no-tune` : skip the network settings (the installer only raises socket buffers and the listen backlog; delete `/etc/sysctl.d/99-noxen.conf` to undo).
- `--bbr` : also switch TCP congestion control to BBR. Off by default: BBR re-measures the path every ~10 s and on long or lossy routes that can look like a stall every 10 seconds. Try it only if you can compare.
- If you give no domain and run it in a terminal, the installer asks once (press Enter to skip).
- `--port 8080`, `--path noxen` : change the port / address path.
- Running it again updates the files and keeps your data and password.
- An older install in `/opt/panel` (path `/panel`) is moved to `/opt/noxen` (path `/noxen`) automatically, data and password kept.

Without `--tls` the panel still answers on `https://IP:PORT/noxen` with its own certificate (ECDSA, with the domain and `localhost` in its Subject Alternative Names; links carry its SHA-256 as `pcs` so modern Xray clients, which refuse `allowInsecure`, can pin it).

## XHTTP (recommended setup)

- Use **`xhttp-stream-one`** with TLS on: one HTTP/2 stream per tunnel, the least overhead. `xhttp-packet-up` is for CDNs that buffer streams.
- XHTTP over HTTP/2 is served **directly** on the TLS connection (main server and extra locations). Before, every request was copied through an extra internal connection; removing that made it roughly 30-65% faster in my tests and uses less memory.
- For the best TLS use a domain and `--tls` (real certificate): clients then verify the certificate normally and the links need no `allowInsecure` / pin.

## Extra locations (256-512 MB servers)

On the new small server run:

```bash
bash install.sh --join 'nx1.…' --domain loc1.example.com --tls
```

(`nx1.…` is the JOIN value from the main panel's **Locations** tab; `--domain/--tls` are optional.) It needs no setup page. The location:

- uses its own certificate: the main panel learns its fingerprint automatically and puts the right pin in that location's links (or none, when the location has a real certificate);
- supports HTTP/2, so XHTTP works there as on the main server, with the same TLS settings;
- sizes its memory budget from its own RAM (80%, minimum 128 MB). In my test an XHTTP location stayed at about 110 MB.

## Free countries (easiest)

```bash
bash install.sh --countries DE,US
```
or Panel > **Exits** > **Add free country**. The panel downloads warp-plus v1.2.6 (checksum pinned), runs it in Psiphon mode on 127.0.0.1, verifies the country every minute and restarts it if it stops working. Then choose it in a config under **Exit country**. These are free shared servers: slower than direct, no guarantee. Exit configs do not offer WireGuard.

## Exits (other countries without your own server)

Panel > **Exits** > Add: a SOCKS5 or HTTP(S) proxy in the country you want, or the preset for a local Cloudflare WARP proxy (127.0.0.1:40000, must already be running). Then choose it in a config or plan under **Exit country**.

- The panel checks the exit's IP and country through Cloudflare, again every 10 minutes. Until that matches, configs using it are blocked. There is never a direct fallback.
- Exit configs use the main server only. TCP and DNS go through the exit (DNS as TCP); all other UDP is dropped, so calls, some games and WireGuard will not work.
- IPv6 or DNS leaks on the customer's own device depend on their app (use TUN / full-tunnel mode).

## Reality (TCP / XHTTP / gRPC), Hysteria2, TUIC, Shadowsocks, VMess, WireGuard (per customer)

Pick any of `vless-reality`, `reality-xhttp`, `reality-grpc`, `hysteria2`, `tuic`, `shadowsocks`, `vmess`, `wireguard` among the config's protocols. Each customer gets their own credentials (derived from the config UUID), the link in their subscription, and the same **data quota, expiry, disable and connection limits** as every other protocol: the engine hands each customer's TCP traffic back to NOXEN, which counts and limits it. The engines (sing-box, plus Xray for Reality) are downloaded automatically the first time a customer uses one, and stop again when nobody does.

| Protocol | Port (change with env) | Notes |
|---|---|---|
| `vless-reality` | 8443/tcp (`NX_REALITY_PORT`) | served by Xray; target site `NX_REALITY_TARGET` (default `www.microsoft.com:443`). `NX_REALITY_ENGINE=singbox` serves it with sing-box instead, for customers on sing-box apps (Hiddify, NekoBox...). |
| `reality-xhttp` | 8449/tcp (`NX_REALITY_XHTTP_PORT`) | REALITY with XHTTP inside (Xray) |
| `reality-grpc` | 8450/tcp (`NX_REALITY_GRPC_PORT`) | REALITY with gRPC inside (Xray) |
| `hysteria2` | 8444/udp (`NX_HY2_PORT`) | salamander obfuscation on (`NX_HY2_OBFS=off` to disable) |
| `tuic` | 8445/udp (`NX_TUIC_PORT`) | BBR congestion control, ALPN h3 |
| `shadowsocks` | 8446/tcp+udp (`NX_SS_PORT`) | Shadowsocks 2022 (`2022-blake3-aes-256-gcm`), per-customer key |
| `vmess` | 8447/tcp (`NX_VMESS_PORT`) | WebSocket + TLS on `/vmess` |
| `wireguard` | 8448/udp (`NX_WG_PORT`) | one peer and one tunnel address per customer |

Good to know:

- Open these ports at your provider's firewall too (the installer opens them in `ufw`/`firewalld`).
- Hysteria2, TUIC and VMess use the panel's TLS certificate (a real one with `--tls`; otherwise the link carries its pin).
- **UDP** traffic (QUIC, games, calls) leaves directly and is **not** counted against the quota. `NX_ENGINE_UDP=block` refuses all UDP except DNS: browsers then fall back from QUIC to TCP and everything counts, at the price of no UDP games or calls.
- A customer's **IP limit is not applied** to these protocols (the engine, not the panel, sees their address).
- Adding or removing a customer on these protocols restarts that engine for a second; other protocols are not touched.
- Main server only: extra locations do not serve them. They use about 60-100 MB of RAM while in use.
- Logs: `engine-sb.log` and `engine-xray.log` in the data folder.

## Choose several protocols per config

In the config form, **Protocols** is a set of chips grouped by family (WebSocket/HTTPUpgrade, XHTTP, gRPC, RAW TCP, Reality, UDP/QUIC, other). Tick as many as you like: the customer's subscription gets one link per chosen protocol, all on the same UUID, quota and limits. `RAW` is the plain TCP transport (VLESS or Trojan straight on the port, the same as Xray's "raw"/"tcp"; links say `type=tcp` because every app understands that name).

## Automatic protection and fair sharing (the "Server" tab)

When 50 to 100 people use a small VPS, NOXEN keeps it healthy instead of letting it freeze:

- It measures the server's stress (delay of its own event loop, CPU, memory) twice a second.
- When stress rises it lowers a global speed ceiling a little; when it falls it raises it again, gradually.
- The ceiling is shared **max-min fairly**: light users are never slowed, heavy users split what is left evenly.
- If the server stays overloaded for several seconds, *new* connections wait; connections already open keep working, just slower.
- Set **VPS line speed** (e.g. 200 Mbps) and the same fairness applies before the server gets busy.
- **Speed limit per config** (Mbps) caps one customer even when the server is idle. **Max per user** caps everybody.
- Also in the installer: systemd gives NOXEN a memory ceiling (slowed at 85% of the RAM, stopped and restarted at 92%) and makes it the first thing the kernel sacrifices, so SSH and the VPS itself stay alive.

My measurement on one CPU core, 60 users (20 heavy downloaders + 40 light): without the controller the heavy users got anywhere from 6.9 to 30 MB/s (a 4x spread) and the page took 127 ms (95th percentile) to answer; with it they got 9.5 to 12.7 MB/s each, and the page took 62 ms, for 11% less total throughput.

Settings (Server tab, or env): `NX_GOV=off`, `NX_GOV_LINE_MBPS`, `NX_GOV_USER_MBPS`, `NX_GOV_LAG_MS` (default 80), `NX_GOV_CPU` (default 90).

The Server tab also shows CPU, memory, load, network speed, online users, the controller's state with charts, and the busiest users, live.

## TLS on the IP address and on the domain

With `DOMAIN` set, every subscription has **two links per protocol**: one to the domain and one to the server's IP (named `IP`). Both present the **domain as the TLS name**, so they verify normally with a real certificate (`--tls`) and are pinned with the self-signed one. The IP link is a safety net when the domain is blocked or poisoned. The self-signed certificate lists the domain, `localhost` and the server's IPs. `PUBLIC_IP` overrides the detected address; `LINK_IP_VARIANT=off` removes the IP links.

## Reset cycles

*Reset traffic every N days* in the config form (monthly plans: 30): usage returns to zero automatically.

## Safe with extra locations

A location keeps serving its customers while the main server is down (from its stored copy) and keeps counting. The main server now writes usage to disk **before** acknowledging it, so even a hard kill of the main server cannot lose usage a location reported. A newly created config reaches a location within about 5 seconds.

## What the server reveals

To anyone who does not know the secret paths the server looks like a stock nginx: the root address shows the default nginx page, unknown paths, wrong subscription links and failed tunnel probes all return the same nginx 404, there is no `X-Powered-By`, and errors never show a stack trace. The root no longer redirects to the panel, so the panel path stays secret. Customers' domain names are resolved on the server (never on their phone), and tunnels cannot reach the server's own private addresses. Leaks that come from the customer's device (WebRTC, IPv6, apps using their own DNS) are controlled by the app: enable "remote DNS" and block IPv6/WebRTC there.

## Protocols per customer

Every config's UUID works on **all** of these at the same time; the config's *Protocol* only chooses which link is put in its subscription (`multi` puts several).

| Protocol | Notes |
|---|---|
| `vless-ws` | WebSocket, path `/ws/<uuid>` |
| `vless-grpc` | gRPC (gun/multi), service `g-<uuid>`, TLS + HTTP/2 |
| `vless-httpupgrade` | HTTPUpgrade, path `/hu/<uuid>` |
| `xhttp-packet-up`, `xhttp-stream-up`, `xhttp-stream-one` | XHTTP |
| `vless-tcp`, `trojan-tcp`, `socks5` | raw TCP |
| `trojan-ws`, `trojan-grpc`, `trojan-httpupgrade` | Trojan (password = the config UUID) on `/trws/<uuid>`, service `tg-<uuid>`, `/trhu/<uuid>` |
| `multi` | several of the above in one subscription |

All of them go through the same limits as before: data quota, expiry, IP limit, connection caps, usage counting. gRPC and the Trojan variants always use TLS. Extra locations keep serving the protocols they already served (WS, XHTTP, TCP, Trojan-TCP); gRPC, HTTPUpgrade and the Trojan WS/gRPC/HTTPUpgrade variants are offered by the main server only.

## Speed

- The memory guard used to be fixed at 256 MB whatever the server had, so it was always near its limit (then refusing new connections, then dropping them). The budget is now 80% of the machine's real RAM (256 MB to 4 GB). Set `MEM_LIMIT_MB` to override.
- The guard no longer forces a full garbage collection every 10-20 s (it freezes every tunnel while it runs).
- HTTP/2 sessions (gRPC, XHTTP) may buffer up to 256 MB instead of Node's 10 MB default, which throttled busy streams on real networks.
- ECDSA certificate (faster TLS handshakes), TLS session resumption.
- If something still stalls, `journalctl -u noxen | grep -E 'PERF|MEM'` shows freezes of the whole server (`[PERF]`) and memory-guard actions (`[MEM]`).

## Security

- TLS 1.2 minimum (`TLS_MIN_VERSION=1.3` for 1.3 only), AEAD + forward-secret cipher suites only, the server chooses the suite.
- Your own certificate: `TLS_CERT_FILE` + `TLS_KEY_FILE` (PEM paths), re-read automatically when the files change.
- Panel pages send a Content-Security-Policy, `X-Frame-Options: DENY`, `Permissions-Policy`, cross-origin isolation headers and, over HTTPS, HSTS (`HSTS=off` disables).

## Docker / by hand

```bash
cp .env.example .env && docker compose up -d     # open http://YOUR-IP:8080/noxen
./start.sh                                       # no Docker, no systemd
```

## Extra locations: domain + IP

Type the location's **domain** in the first field and its **IP** in the second. Customers get two links for that location (the IP one is named `... · IP`). TLS stays on for both and the IP link keeps the domain as its TLS name. Extra locations must run the same `server.js`.

## Settings (`.env`)

| Variable | What it does |
|---|---|
| `PORT` | Port to listen on (default 8080). |
| `NOXEN_PATH` | Address path (default `noxen`). |
| `AUTO_SETUP=primary` | Skip the first-visit setup page (the installer sets this). |
| `NOXEN_PASSWORD` | Set the password from here (8+ chars). A password changed inside NOXEN is kept after restarts unless this value changes. |
| `SETUP_KEY` | Extra key required on the first-visit page. |
| `DOMAIN` | Domain used in generated links. |
| `TRUST_PROXY=true` | Use when nginx, Caddy or Cloudflare is in front. |
| `BK_DATA_DIR` | Data folder (default `./data`). |
| `UUID`, `SUB_TOKEN` | Keep the same default config and subscription token if data is wiped. |
| `LOG_LEVEL` | Default is quiet. `info` shows normal output, `silent` also hides warnings. |
| `MEM_LIMIT_MB` | Memory budget in MB (default: 80% of the machine's RAM, 256 to 4096). |
| `TLS_CERT_FILE`, `TLS_KEY_FILE` | Use your own (CA-signed) certificate. |
| `TLS_MIN_VERSION` | `1.3` = refuse TLS 1.2. |
| `HSTS` | `off` = do not send Strict-Transport-Security. |
| `ENABLE_REALITY`, `ENABLE_VLESS_GRPC`, `ENABLE_HYSTERIA2`, `ENABLE_TUIC`, `ENABLE_SS`, `ENABLE_WIREGUARD` | Turn on protocols that need the sing-box / Xray engine. |
| `NOXEN_MAX_CONNS`, `NOXEN_MAX_CONNS_PER_CONFIG` | Connection caps. |

The old `PANEL_*` names still work everywhere (`PANEL_PATH`, `PANEL_PASSWORD`, ...).

## Logging

No access or request log files are written. Usage totals per config are stored in the data folder (that is how quotas work). Your host, reverse proxy or firewall may keep their own logs.

## Security tips

- Long password, `SETUP_KEY` before the first start on a public IP, and a custom `NOXEN_PATH`.
- Use HTTPS (`--tls`, or Caddy / nginx) and set `TRUST_PROXY=true` behind a proxy.
- Back up the `data` folder: it holds all configs and the password hash.

## Files kept under old names

For compatibility with existing installs and backups: the data file `noxen.json`, backup file names and the `x-noxen-relay` header used by Cloudflare relays.

## Uninstall

```bash
sudo bash deploy/uninstall.sh          # keeps your data
sudo bash deploy/uninstall.sh --purge  # deletes everything
```
