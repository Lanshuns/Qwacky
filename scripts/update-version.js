import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const packageJsonPath = path.join(__dirname, '..', 'package.json');
const packageJson = JSON.parse(fs.readFileSync(packageJsonPath, 'utf8'));
const version = packageJson.version;

if (typeof version !== 'string' || !/^\d+(\.\d+){0,3}$/.test(version)) {
  console.error(`Invalid version "${version}" in package.json: expected 1 to 4 dot-separated integers (e.g. 3.0.0)`);
  process.exit(1);
}

let updatesMade = false;

function updateManifestVersion(manifestPath, manifestName) {
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  if (manifest.version !== version) {
    manifest.version = version;
    fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2));
    console.log(`Updated ${manifestName} manifest to version ${version}`);
    updatesMade = true;
  }
}

updateManifestVersion(path.join(__dirname, '..', 'manifest.chrome.json'), 'Chrome');
updateManifestVersion(path.join(__dirname, '..', 'manifest.firefox.json'), 'Firefox');

if (updatesMade) {
  console.log('Version updates complete.');
} else {
  console.log(`No version changes needed. Current version: ${version}`);
}
