# Deployment

Docker Compose runs the project on one server. `web` (Next.js) and `worker` (rounds) are separate containers with their own images. They share one SQLite file in the `youknow_data` volume. Only the worker gets keys. nginx and certbot run on the host and pass requests to `web` on `127.0.0.1:3100`.

The worker is off until the market contract is deployed: without it there are no events to read, and the rest of its work is not built yet. See `compose.yaml`.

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

The two containers are updated separately, so a change to the site does not restart the worker.

The site updates itself. Cron runs `autodeploy.sh` every minute: it waits until the checks on the latest `main` commit are green, builds the image and replaces only `web`. If the new version is not healthy, it goes back to the previous image and writes to the Telegram group. A commit that failed for any reason (checks, build, health, disk space, local changes) is not tried again by cron, also when its checks are re-run and turn green or disk space is freed: merge a fix or deploy by hand. If the log mentions `index.lock` and no git command is running, delete `.git/index.lock` first.

Turn it on once. On a server that was installed earlier, first run `git pull --ff-only` in the checkout to get the script. Once the checks are green, the first run deploys the latest `main` even if the checkout is already on it, because the script cannot know which commit the running container is from:

```bash
mkdir -p ~/.local/state/youknow
(crontab -l 2>/dev/null | grep -v youknow/deploy/autodeploy.sh; echo '* * * * * $HOME/projects/youknow/deploy/autodeploy.sh >>$HOME/.local/state/youknow/autodeploy.log 2>&1') | crontab -
```

Pause it with `touch ~/.config/youknow/autodeploy-off`, and remove that file to resume. Check the site after pausing: a paused server does not finish an interrupted update either. The log is `~/.local/state/youknow/autodeploy.log`.

To deploy the latest `main` by hand, also while automatic updates are paused or after a failure. The checks must be green here too:

```bash
~/projects/youknow/deploy/autodeploy.sh --now
```

The worker is only updated by hand, once it is enabled and while it is not sending transactions. `flock` keeps site updates out until both steps are done:

```bash
cd ~/projects/youknow/deploy
flock ~/.local/state/youknow/autodeploy.lock sh -c 'docker compose build worker && docker compose up -d --no-deps worker'
```

The worker has its own image, so this does not touch the site.

The current site image and the one to return to (`youknow:previous`) are kept, older ones are deleted. The server is shared, so never run `docker image prune` without `--filter label=project=youknow`.

## Short rounds

The worker opens only the hourly series by itself. `short-rounds.sh` asks it for a 5-minute round every 5 minutes, 10 minutes ahead, so the rounds follow each other without a pause. The last one ends at 23:00 on 27 December 2026, Chiang Mai time. The script runs next to the containers and does not restart them. It does not survive a restart of the server.

Start it once. A second copy would open every round twice:

```bash
cd ~/projects/youknow/deploy
rm -f ~/.config/youknow/short-rounds-off
nohup setsid ./short-rounds.sh >>~/.local/state/youknow/demo-rounds.log 2>&1 </dev/null &
```

Stop it with `touch ~/.config/youknow/short-rounds-off`. Rounds that are already open are played to the end.

## Backups

The `backup` container copies the database every 10 minutes into the `youknow_backups` volume and keeps the copies for at least 24 hours. They hold unrevealed forecasts: never take them off the server.

```bash
docker compose logs --tail 5 backup
docker compose exec -T backup ls -l /backups </dev/null
```

To restore, give the file name of a copy:

```bash
cd ~/projects/youknow/deploy
./restore.sh app-....sqlite
```

The script stops the containers, saves the current database files unchanged in `/backups/before-restore-<time>`, puts the copy in place and starts `web` and `backup` again. Delete that folder when it is no longer needed. Start the worker yourself after checking the result: `docker compose start worker`.

`autodeploy.sh` also restarts `backup` when its files change. By hand:

```bash
flock ~/.local/state/youknow/autodeploy.lock docker compose up -d --no-deps --force-recreate backup
```

## Alerts

Cron runs `alert.sh` every minute. It writes to the team's Telegram group when the site or the worker has been silent for 3 minutes, or when the worker reports a problem, and again when that is over. What each code means and what to do is in [worker.md](../docs/specs/worker.md#10-health-and-problems), section 10. The check covers the worker once it has run on this database, so updating the worker for more than 3 minutes gives a message too.

To see the open problems with their details, look for `"problem"` in the log of the worker. Test the script with `node --test deploy/alert.test.mjs`.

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

## Putting Cloudflare in front of the site (not done)

Visitors far from the server wait about 0.2 seconds for every round trip, and the first page needs several. With the
Cloudflare proxy the connection ends near the visitor, and the files in `/_next/static/` come from its cache.

1. nginx must learn the address of the visitor first. Otherwise the rate limit counts everybody who comes through one
   Cloudflare address together. Add `set_real_ip_from` for every
   [Cloudflare range](https://www.cloudflare.com/ips/), `real_ip_header CF-Connecting-IP`, and send
   `X-Forwarded-For $remote_addr` instead of `$proxy_add_x_forwarded_for`. Only then is the last address the visitor's.
2. In Cloudflare set SSL to Full (strict) and keep the certificate of certbot on the server.
3. Turn on the proxy for the DNS record of the site. Do not cache `/api/` or the pages: they say `no-store` or change.
4. Check the limit from two networks, an MCP client, and a purchase, which can wait 20 seconds for its answer.

To go back, turn the proxy off in DNS.
