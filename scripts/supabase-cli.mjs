// Runs the Supabase CLI with the arguments it receives, keeping its stdio and exit code.
// On Windows, Smart App Control blocks the unsigned Windows CLI binary, so it runs the
// Linux CLI installed in WSL Ubuntu instead, from the same directory.
import { spawnSync } from 'node:child_process';
import process from 'node:process';

/** Maps a Windows path such as C:\opt\app to its WSL mount, /mnt/c/opt/app. */
function toWslPath(windowsPath) {
  const match = /^([A-Za-z]):[\\/]?(.*)$/.exec(windowsPath);
  if (!match) {
    throw new Error(`Cannot map ${windowsPath} to a WSL path.`);
  }
  const [, drive, rest] = match;
  return `/mnt/${drive.toLowerCase()}/${rest.replaceAll('\\', '/')}`;
}

function cliCommand(args) {
  if (process.platform === 'win32') {
    return {
      file: 'wsl.exe',
      args: ['-d', 'Ubuntu', '--cd', toWslPath(process.cwd()), '--', 'supabase', ...args],
    };
  }
  return { file: 'npx', args: ['supabase', ...args] };
}

const { file, args } = cliCommand(process.argv.slice(2));
const result = spawnSync(file, args, { stdio: 'inherit' });

if (result.error) {
  console.error(result.error.message);
  process.exit(1);
}
process.exit(result.status ?? 1);
