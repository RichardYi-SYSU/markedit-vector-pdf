// Copy the built extension into MarkEdit's scripts folder. Relaunch MarkEdit afterwards.
import { copyFileSync, existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

const name = 'markedit-vector-pdf.js';
const source = join(import.meta.dirname, '..', 'dist', name);
const dest = join(homedir(), 'Library/Containers/app.cyan.markedit/Data/Documents/scripts', name);
if (!existsSync(source)) {
  console.error(`Missing ${source}; run "npm run build" first.`);
  process.exit(1);
}
copyFileSync(source, dest);
console.log(`Installed to ${dest}`);
console.log('Relaunch MarkEdit to load it: osascript -e \'quit app "MarkEdit"\' -e \'delay 1\' -e \'launch app "MarkEdit"\'');
