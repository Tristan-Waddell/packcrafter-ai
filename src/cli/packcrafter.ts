#!/usr/bin/env node

const [command, ...args] = process.argv.slice(2);

if (!command || command === '--help' || command === '-h' || command === 'help') {
  process.stdout.write('PackCrafter\n\nUsage:\n  packcrafter setup\n  packcrafter test theme "cozy farming and exploration"\n  packcrafter create --theme "cozy farming and exploration" --mods 20\n\nCommands:\n  setup   Configure AI theme search\n  test    Test pack generation features\n  create  Generate and verify a modpack\n\nRun packcrafter create --help or packcrafter test --help for options.\n');
} else if (command === 'create') {
  process.argv = [process.argv[0], process.argv[1], ...args];
  void import('./generator-generate');
} else if (command === 'setup') {
  process.argv = [process.argv[0], process.argv[1], ...args];
  void import('./setup');
} else if (command === 'test') {
  const [test, ...testArgs] = args;
  if (!test || test === '--help' || test === '-h') {
    process.stdout.write('Usage: packcrafter test theme ["theme description"] [options]\n\nCommands:\n  theme  Preview theme search phrases\n');
  } else if (test === 'theme') {
    process.argv = [process.argv[0], process.argv[1], ...testArgs];
    void import('./theme');
  } else {
    process.stderr.write(`Unknown test: ${test}. Run packcrafter test --help for usage.\n`);
    process.exitCode = 1;
  }
} else {
  process.stderr.write(`Unknown command: ${command}. Run packcrafter --help for usage.\n`);
  process.exitCode = 1;
}
