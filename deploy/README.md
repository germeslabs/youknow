# Deployment

Docker Compose runs the project on one server. `web` (Next.js) and `worker` (rounds) are separate containers from one image. They share one SQLite file in the `youknow_data` volume. Only the worker gets keys. nginx and certbot run on the host and pass requests to `web` on `127.0.0.1:3100`.

The worker is off until its code exists, see `compose.yaml`.

Never commit the server address, user names, the domain or filled-in env files.

## First install

Needs Docker with Compose 2.24 or newer, and a user in the `docker` group. The repository is public, so no deploy key is needed.

```bash
git clone https://github.com/germeslabs/youknow.git ~/projects/youknow
cd ~/projects/youknow/deploy
docker compose up -d --build --wait
curl -fsS http://127.0.0.1:3100/api/health
```

Then the domain. It needs nginx, certbot and a DNS A record:

```bash
sed 's/@DOMAIN@/<domain>/' nginx/youknow.conf | sudo tee /etc/nginx/sites-available/youknow.conf >/dev/null
sudo ln -s /etc/nginx/sites-available/youknow.conf /etc/nginx/sites-enabled/
sudo nginx -t && sudo systemctl reload nginx
sudo certbot --nginx --redirect -d <domain>
```

If `nginx -t` fails, remove the link again: a broken file would take down the other sites on the next nginx restart. Do not repeat the first command later, it would drop the HTTPS part added by certbot.

## Worker keys

```bash
cd ~/projects/youknow/deploy
install -d -m 700 ~/.config/youknow
[ -e ~/.config/youknow/worker.env ] || install -m 600 env/worker.env.example ~/.config/youknow/worker.env
```

Fill in the values in that file on the server.

## Update

```bash
cd ~/projects/youknow/deploy
git pull --ff-only
docker compose up -d --build --wait
docker image prune -f --filter label=project=youknow
```

The last command removes only our old images. The server is shared, so never prune without the filter.

## Check

```bash
docker compose ps
docker compose logs --tail 50 web
```

Never run `docker compose down -v`: `-v` deletes the database.
