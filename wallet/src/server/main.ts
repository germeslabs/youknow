/**
 * The process that an agent client starts over stdio. Ticket W03 replaces this placeholder with the MCP server. Until
 * then it fails loudly, so that nobody registers a server that does nothing. Stdout stays empty: it belongs to MCP.
 */
process.stderr.write("The local YouKnow server is not implemented yet.\n");
process.exitCode = 1;
