# Deployment

Docker Compose runs the project on one server. `web` (Next.js) and `worker` (rounds) are separate containers with their own images. They share one SQLite file in the `youknow_data` volume. Only the worker gets keys. nginx and certbot run on the host and pass requests to `web` on `127.0.0.1:3100`.

The worker is off while it is a skeleton that does no work, see `compose.yaml`.

Never commit the server address, user names, the domain or filled-in env files.

## First install

Needs Docker with Compose 2.24 or newer, and a user in the `docker` group. The repository is public, so no deploy key is needed.

Everyone deploys from the same server account and the same checkout: the env files are in the home directory of that account.

```bash
git clone https://github.com/germeslabs/youknow.git ~/projects/youknow
cd ~/projects/youknow/deploy
docker volume create youknow_backups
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

The two containers are updated separately, so a change to the site does not restart the worker. Site:

```bash
cd ~/projects/youknow/deploy
git pull --ff-only
docker compose up -d --build --wait --no-deps web
docker image prune -f --filter label=project=youknow
```

Worker, once it is enabled, and only while it is not sending transactions:

```bash
cd ~/projects/youknow/deploy
git pull --ff-only
docker compose build worker
docker compose up -d --no-deps worker
```

The worker has its own image, so this does not touch the site.

The prune command removes only our old images. The server is shared, so never prune without the filter.

## Backups

The `backup` container copies the database every 10 minutes into the `youknow_backups` volume and keeps the copies for 24 hours. They hold unrevealed forecasts: never take them off the server.

```bash
docker compose logs --tail 5 backup
docker compose exec -T backup ls -l /backups </dev/null
```

To restore, give the file name of a copy:

```bash
cd ~/projects/youknow/deploy
./restore.sh app-....sqlite
```

The script stops the containers, saves the current database files unchanged in `/backups/before-restore-<time>`, puts the copy in place and starts `web` and `backup` again. Start the worker yourself after checking the result: `docker compose start worker`.

After a change to `backup.mjs` or to the `backup` part of `compose.yaml`:

```bash
docker compose up -d --no-deps --force-recreate backup
```

## Alerts

Cron runs `alert.sh` every minute. It writes to the team's Telegram group when the site has been silent for 3 minutes, and again when it is back. The worker is not covered yet.

```bash
cd ~/projects/youknow/deploy
install -d -m 700 ~/.config/youknow
[ -e ~/.config/youknow/alert.env ] || install -m 600 env/alert.env.example ~/.config/youknow/alert.env
```

Fill in that file on the server, then send a test message and turn the check on:

```bash
./alert.sh --test
(crontab -l 2>/dev/null | grep -v youknow/deploy/alert.sh; echo '* * * * * $HOME/projects/youknow/deploy/alert.sh') | crontab -
```

## Check

```bash
docker compose ps
docker compose logs --tail 50 web
```

Never run `docker compose down -v`: `-v` deletes the database.
