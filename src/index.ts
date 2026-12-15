#!/usr/bin/env node
/**
 * Entry point: loads the configuration and data, then serves the MCP server
 * over stdio and closes it cleanly on SIGINT/SIGTERM.
 *
 * stdout carries JSON-RPC, so diagnostics go to stderr. Keep logic out of
 * this file: it only wires things together and is not covered by unit tests
 * (`test/stdio.e2e.test.ts` exercises it against `dist/index.js`).
 */
import { serveStdio } from '@modelcontextprotocol/server/stdio';
import { configFromEnvironment } from './config.js';
import { createServer, SERVER_NAME, SERVER_VERSION } from './server.js';
import { IncidentRepository } from './store/incident-repository.js';

const config = configFromEnvironment(process.env);

let repository: IncidentRepository;
try {
  repository = await IncidentRepository.open({
    fixturePath: config.dataPath,
    storePath: config.storePath,
    writeEnabled: config.writeEnabled,
    deleteEnabled: config.deleteEnabled,
  });
} catch (error) {
  console.error(`${SERVER_NAME}: no se pudieron cargar las incidencias:`, error);
  process.exit(1);
}

const handle = serveStdio(() => createServer({ repository, docsDirectory: config.docsDirectory }));

// Close the connection cleanly on Ctrl+C or when the host stops the server.
// Node doesn't exit while a store write (temporary file + rename) is still in
// flight, so it finishes first. Registering these listeners disables Node's
// default exit, so a timer forces it if something still keeps the event loop
// alive.
function shutdown(signal: NodeJS.Signals): void {
  console.error(`${SERVER_NAME} received ${signal}, shutting down`);
  setTimeout(() => process.exit(), 2000).unref();
  handle.close().catch((error: unknown) => {
    console.error(`${SERVER_NAME}: error while closing:`, error);
    process.exitCode = 1;
  });
}
process.once('SIGINT', shutdown);
process.once('SIGTERM', shutdown);

// Printed last: once it is out, the signal handlers above are in place.
console.error(
  `${SERVER_NAME} ${SERVER_VERSION} running on stdio with ${repository.all().length} incidents ` +
    `(${repository.deleteEnabled ? 'escritura y borrado habilitados' : repository.writeEnabled ? 'escritura habilitada' : 'solo lectura'})`,
);

// No uncaughtException/unhandledRejection handlers: Node's default (stack
// trace on stderr, exit code 1) is the right behaviour for a crash.
