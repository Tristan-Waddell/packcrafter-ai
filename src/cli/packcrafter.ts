#!/usr/bin/env node

const [command, ...args] = process.argv.slice(2);

if (!command || command === '--help' || command === '-h' || command === 'help') {
  process.stdout.write('PackCrafter\n\nUsage:\n  packcrafter create --theme "cozy farming and exploration" --mods 20\n\nCommands:\n  create  Generate and verify a modpack\n\nRun packcrafter create --help for options.\n');
} else if (command === 'create') {
  process.argv = [process.argv[0], process.argv[1], ...args];
  void import('./generator-generate');
} else {
  process.stderr.write(`Unknown command: ${command}. Run packcrafter --help for usage.\n`);
  process.exitCode = 1;
}
