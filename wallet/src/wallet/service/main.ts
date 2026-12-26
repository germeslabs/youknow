/**
 * The wallet service. The native host starts it and speaks with it over stdin and stdout, see `src/ipc/host`. Ticket W04
 * replaces this placeholder. Until then it fails loudly. Stdout stays empty: it belongs to the host channel.
 */
process.stderr.write("The YouKnow wallet service is not implemented yet.\n");
process.exitCode = 1;
