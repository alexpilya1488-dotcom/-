const { downloadArtifact } = require('@electron/get');
const extractZip = require('extract-zip');
const fs = require('fs');
const path = require('path');

const VERSION = '44.0.0';
const OUT_DIR = path.join(__dirname, 'dist', 'Game-win32-x64');

async function main() {
  console.log('Downloading Electron win32/x64 prebuilt binary...');
  const zipPath = await downloadArtifact({
    version: VERSION,
    artifactName: 'electron',
    platform: 'win32',
    arch: 'x64',
  });
  console.log('Downloaded:', zipPath);

  fs.rmSync(OUT_DIR, { recursive: true, force: true });
  fs.mkdirSync(OUT_DIR, { recursive: true });

  console.log('Extracting...');
  await extractZip(zipPath, { dir: OUT_DIR });

  // Rename electron.exe -> Game.exe (plain rename, no PE metadata edit needed)
  fs.renameSync(path.join(OUT_DIR, 'electron.exe'), path.join(OUT_DIR, 'Game.exe'));

  // Copy app resources into resources/app
  const appDir = path.join(OUT_DIR, 'resources', 'app');
  fs.mkdirSync(appDir, { recursive: true });
  for (const file of ['main.js', 'game.html', 'package.json']) {
    fs.copyFileSync(path.join(__dirname, file), path.join(appDir, file));
  }

  console.log('Done. Output at', OUT_DIR);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
