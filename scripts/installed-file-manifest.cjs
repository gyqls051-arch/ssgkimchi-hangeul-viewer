'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createHash } = require('node:crypto');

async function digest(file) {
  const hash = createHash('sha256');
  for await (const chunk of fs.createReadStream(file)) hash.update(chunk);
  return hash.digest('hex');
}

async function installedFiles(root, relative = '') {
  const names = await fs.promises.readdir(path.join(root, relative));
  const files = [];
  for (const name of names.sort()) {
    const rel = path.join(relative, name);
    const full = path.join(root, rel);
    const entry = await fs.promises.lstat(full);
    if (entry.isDirectory()) files.push(...await installedFiles(root, rel));
    else if (entry.isFile() && entry.nlink === 1) files.push({ path: rel.replaceAll('\\', '/'), sha256: await digest(full) });
    else throw new Error('Unsupported packaged file: ' + rel);
  }
  return files;
}

async function afterSign(context) {
  if (context.electronPlatformName !== 'win32') return;
  const dir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'ssak-owned-files-'));
  const filename = path.join(dir, 'owned-files.json');
  const files = await installedFiles(context.appOutDir);
  const marker = createHash('sha256').update(context.packager.appInfo.version, 'ascii').digest('hex');
  files.push({ path: 'install-complete.txt', sha256: marker });
  const icon = path.join(__dirname, '..', 'resources', 'icon.ico');
  const iconEntry = await fs.promises.lstat(icon).catch((error) => {
    if (error.code === 'ENOENT') return null;
    throw error;
  });
  if (iconEntry !== null) {
    if (!iconEntry.isFile() || iconEntry.nlink !== 1) throw new Error('Unsupported installer icon');
    files.push({ path: 'uninstallerIcon.ico', sha256: await digest(icon) });
  }
  await fs.promises.writeFile(filename, JSON.stringify(files), { flag: 'wx' });
  process.env.SSAK_NSIS_OWNED_FILES = filename;
}

module.exports = { afterSign, installedFiles };
