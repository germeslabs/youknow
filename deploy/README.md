# Deployment

One server runs two systemd services behind nginx: `youknow-web` (Next.js) and `youknow-worker` (rounds). They share one SQLite file in `/var/lib/youknow`. Only the worker has keys.

Never commit the server address, user names, the domain or filled-in env files.

## First install

You need a DNS A record for the domain, plus Node 24, pnpm, nginx and certbot on the server. The repository is public, so no deploy key is needed. `/opt/youknow` must belong to the user who builds.

```bash
git clone https://github.com/germeslabs/youknow.git /opt/youknow
cd /opt/youknow
pnpm install --frozen-lockfile
pnpm build
sudo DOMAIN=<domain> NODE_BIN=<path to node 24> ./deploy/setup.sh
sudoedit /etc/youknow/web.env
sudo systemctl enable --now youknow-web
sudo systemctl reload nginx
sudo certbot --nginx -d <domain>
```

When the worker exists, run `setup.sh` again with `WORKER_ENTRY=<path relative to app/>`, fill in `/etc/youknow/worker.env` and enable `youknow-worker`.

## Update

```bash
cd /opt/youknow
git pull --ff-only
pnpm install --frozen-lockfile
pnpm build
sudo systemctl restart youknow-web youknow-worker
```

## Check

```bash
curl -fsS https://<domain>/api/health
systemctl status youknow-web youknow-worker
journalctl -u youknow-worker -n 50
```
