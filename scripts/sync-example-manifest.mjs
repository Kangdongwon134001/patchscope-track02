import fs from 'node:fs/promises';
import path from 'node:path';
import {createHash} from 'node:crypto';

// Refresh metadata after editing the bundled, trusted example files.
const base=path.resolve('public/examples');
const manifest=path.join(base,'catalog.json');
const catalog=JSON.parse(await fs.readFile(manifest,'utf8'));
for(const example of catalog) for(const version of example.versions) for(const file of example.files[version]) {
  const bytes=await fs.readFile(path.join(base,example.id,version,file.path));
  file.bytes=bytes.length;
  file.hash=createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex');
}
await fs.writeFile(manifest,JSON.stringify(catalog,null,2)+'\n');
