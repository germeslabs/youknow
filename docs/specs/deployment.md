# Deployment

How youknow runs on the server and which rules the code must follow to run there. Commands are in
[`deploy/README.md`](../../deploy/README.md); this file says what must be true and why.

Alex made the main choices on 26 December 2026: Docker Compose with separate containers and one shared SQLite file,
automatic updates of `web` and manual updates of `worker`, backups, alerts, and who has server access. This is the target state.
"Not built" marks behaviour that has no code yet. The worker
only copies contract events into the database so far: it opens and settles no rounds and sends nothing. Storage and
payments in `web` are not built either, and its MCP server is built in part, see [mcp.md](mcp.md).

Out of scope: contract deployment, round logic, API design.

## Overview

```mermaid
flowchart LR
  user["Browsers and agents"] -->|HTTPS| nginx
  subgraph server["One server"]
    nginx["nginx + certbot (host)"] -->|"127.0.0.1:3100"| web
    subgraph compose["Docker Compose"]
      web["web: Next.js"]
      worker["worker: rounds"]
      db[("SQLite file in a volume")]
    end
    web <--> db
    worker <--> db
  end
  web -->|reads| chain["Base Sepolia"]
  worker <-->|reads, transactions| chain
  pyth["Pyth"] -->|prices| worker
```

| Part | Job | Keys |
| --- | --- | --- |
| `web` | Pages, API, MCP. Accepts forecasts and signed payments and stores them in the database. Never sends a transaction. | None |
| `worker` | Reads contract events, creates and settles rounds, reveals forecasts, sends payments and payouts. | All server keys |
| nginx, certbot | HTTPS for the public domain. They stay on the host because it also serves other sites. | TLS only |

## Requirements

### Containers

1. `web` and `worker` are separate applications, in `app/` and `worker/`, each with its own Dockerfile and image. Both
   images are built from the repository root, because both need `shared/`. They use Node 26 for builds and at runtime.
   The backup service uses the web image. CI checks the Node major version in both images against `.nvmrc`.
   The web and worker images may run different commits, see [Updates](#updates).
2. Exactly one `worker` runs at any time. Two would compete for transaction numbers. Never scale it, and never run a
   second one elsewhere with the same keys. Nobody sends transactions by hand from these keys while it runs.
3. The worker is a separate process, never started inside Next.js. A site update must not stop settlement.
4. Processes run as a non-root user, without extra Linux capabilities.
5. A crashed process restarts by itself, unless someone stopped it on purpose.
6. Memory and log size are limited, so that one container cannot starve the other or fill the disk.
7. The worker stays behind the Compose profile `worker` until it has work to do. Without its env file it must not start.
8. After a server reboot both containers start by themselves. This needs Docker itself enabled at boot.

### Network

1. `web` is published on `127.0.0.1:3100` only. Docker's published ports bypass the host firewall, so a port without
   an address would be open to the internet.
2. The worker publishes no port.
3. Existing services and sites on the server must keep working. Check the nginx configuration before every reload.

### Database

1. One SQLite file in a named volume, in WAL mode. Both containers must be on the same host: WAL does not work over a
   network file system.
2. A write that meets a lock waits up to 5 seconds. The worker's lease renewal and heartbeat wait only 250 ms, because
   waiting stops its whole process: the renewal is tried again after a second, the heartbeat after the next step. Start every write transaction with `BEGIN IMMEDIATE`: one that reads
   first and writes later can fail at once instead of waiting. Keep transactions short, and never hold one open during
   a network request.
3. Rebuilding or replacing containers keeps the data. Deleting the volume deletes it.
4. Schema changes only add tables or columns, because old and new code can use the same file for hours. New columns
   are nullable or have a default. Both containers may run the same change at once, so it must be safe to repeat. The tables are defined
   once, in `shared/src/db`.
5. Contract events can be read again from the chain. Submitted forecasts that are not revealed yet exist only in this
   file, together with their salts. Without them the server cannot reveal, and a seller who has no copy loses the stake.
   Signed payments waiting to be sent also exist only here.

### Configuration and keys

1. Real values live in env files on the server, outside the repository, readable only by their owner. The repository
   has examples with variable names only.
2. `web` gets no private key and no paid API key. It faces the internet.
3. Keys never enter the image, the build arguments, the logs or a chat.
4. Never commit the server address, user names or unrevealed forecasts: this repository is public.
5. Alex and Ivan have server access. They type the keys into the file on the server themselves.
6. Everyone deploys from the same server account and the same checkout. The env files are in that account's home
   directory, so Compose started from another account would not find them.

Access to the Docker socket equals root on the host, so everyone in the `docker` group can read the keys.

### Updates

1. `web` updates itself after every merge into `main`, once the checks `quality` and `image` from GitHub
   Actions are green for that exact commit. When the pull request from `next` has passed them on the same files and
   `main` was green before, both end green within seconds, without a second run. After a change of `pnpm-lock.yaml`
   everything runs again.
2. `worker` is updated only by hand. A merge never restarts it. Update it when it is not sending transactions.
3. The server fetches `main` on a timer. GitHub gets no key to the server.
4. If the build fails, or the new `web` is not healthy within 3 minutes, the server restores the previous image together
   with its `compose.yaml`, does not try the same commit again, and sends a message to the team's Telegram group.
   After an interrupted update the next run, unless updates are paused, first puts the last healthy image back, then tries again. On the first
   automatic update the commit of the old container is unknown, so only its image comes back, not its `compose.yaml`.
5. An update touches one service only (`--no-deps`). The current site image has the tag `youknow:latest` and the one
   to return to `youknow:previous`; older ones are deleted. The server keeps the commit and image ID of the last healthy
   version. The worker has its own image, `youknow-worker`. Before it is turned on, the tag needs
   its commit. Not built.
6. Every update, automatic or by hand, and every restore takes the same lock. Site updates use an exact commit. A build
   must not starve the worker: while it runs, automatic updates wait from minute 53 to minute 5 of every hour, when
   hourly rounds are settled.
7. Automatic updates can be switched off on the server with one command, for example during the demo.
8. A pause of a few seconds on the site is acceptable, and a few minutes when an update fails.
9. `web` can be newer than `worker` for hours. A change that needs both works with the old worker until it is updated.
10. On `SIGTERM` the worker takes no new work and finishes the transaction in flight. It waits up to 25 seconds, Compose gives it 40.
    After a start it looks at the contract and does whatever is missing, so a stop at any moment is safe. The stop is built, transactions are not.
11. A rollback does not touch the database; the add-only schema rule makes that possible.
12. Proposed, not confirmed: from Sunday, 27 December, 06:00 (Chiang Mai) only urgent fixes are merged, because a merge
    is a deployment. Submission closes at 08:00.

A merge into `main` can change what runs on the server, next to the keys. The approval by a code owner is therefore also
the approval to deploy. For a change of the interface only, this can be the approval of @KonAnTur, see
[CODEOWNERS](../../.github/CODEOWNERS).

### Backups

1. A copy every 10 minutes, kept for at least 24 hours, on the same server but outside the database volume.
2. Copies are made with SQLite's backup function. Copying the file of a running database can lose the latest writes,
   which are in the `-wal` file.
3. Copies contain unrevealed forecasts. They have the same access rules as the keys and never leave the server.
4. This protects from a bad update or a deleted file, not from losing the server.
5. To restore: stop both containers, delete `app.sqlite-wal` and `app.sqlite-shm`, put the copy in place, start. A
   leftover `-wal` file can bring back changes made after the copy.
6. After a restore the payment states may be old. The worker checks the chain before it sends a payment again.
7. A restore is tried once before the night series of rounds.

### Health and alerts

1. `GET /api/health` returns 200 when `web` answers. Compose uses it to decide whether the container is healthy.
   It must also read from the database, otherwise a version that cannot use it counts as healthy and is not rolled back.
2. The worker writes the time of its last completed step to the database. `/api/health` reports it as a separate field.
   A stale worker does not turn the response into an error, otherwise it would block a site update.
3. Docker restarts a process that exits, but not one that hangs. A check on the host sends a message to the
   team's Telegram group when `web` or the worker has been silent for 3 minutes. The bot token
   is kept only on the server. A worker that has never run on this database is not reported.
4. A worker can be alive and still fail. It writes its problems to the database, for example: Pyth rejects the key, a round
   is not settled 10 minutes after its end, ETH for gas is running out, or event reading is more than a minute behind.
   `/api/health` shows the codes of the open ones, and the check on the host sends one message when a code appears and one
   when it has been gone for 5 minutes, counted from the first answer without it. An answer without a valid list says
   nothing about the problems, so they stay open. A second problem with the same code gives no new message: the log has
   every one.
   The codes are in [worker.md](worker.md#10-health-and-problems).

### Environments

Only one deployment runs on the server. Changes are checked locally with `pnpm dev`, without Docker. A local worker uses
its own test keys, never the server's.

## Rejected

| Option | Why not |
| --- | --- |
| systemd services | Would require Node 26 on a host that runs other services. Docker keeps it in the image. |
| Vercel | The SQLite file does not persist there, and the worker would need another host. |
| A database container | SQLite is a file. One server does not need a database server. |
| nginx in a container | The host's nginx already owns ports 80 and 443 for other sites. |

## Done when

- [x] The public address opens over HTTPS, and port 3100 does not answer from outside.
- [ ] Data survives a rebuild of both containers.
- [ ] A merge updates `web` without anyone logging in, and leaves the worker's start time unchanged.
- [ ] A version of `web` that does not start is replaced by the previous one, and the team gets a message.
- [ ] `docker compose exec web env` shows no keys.
- [ ] The worker, stopped in the middle of a round, settles it after a restart.
- [x] A copy of the database has been restored once.
- [ ] Docker is enabled at boot, and both containers have a restart policy. Do not restart the server to test it: other
      services run there.
- [ ] A stopped worker causes a message within 5 minutes.
