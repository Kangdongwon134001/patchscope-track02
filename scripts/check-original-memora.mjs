import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {unzipSync} from 'fflate';
import {chromium} from 'playwright';
import {staticServer} from '../runner/cli.mjs';
import path from 'node:path';
import os from 'node:os';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';

// Audit the archived original before replacing the public teaching fixture.
const archive=process.argv[2]??'tests/fixtures/memora/original-before.zip';
const root=await mkdtemp(path.join(os.tmpdir(),'patchscope-original-'));
let server,browser;
try {
  for(const [name,data] of Object.entries(unzipSync(new Uint8Array(await readFile(archive))))){
    const dest=path.resolve(root,name);if(!dest.startsWith(root+path.sep))throw Error('경로 오류');
    await mkdir(path.dirname(dest),{recursive:true});await writeFile(dest,data);
  }
  server=await staticServer(root);browser=await chromium.launch({headless:true,...(process.env.PATCHSCOPE_BROWSER?{executablePath:process.env.PATCHSCOPE_BROWSER}:{})});
  const page=await browser.newPage();await page.goto(server.origin,{waitUntil:'networkidle'});
  await page.locator('[data-action="mode"][data-mode="water"]').click();await page.locator('[data-action="start"]').click();
  const undo=page.locator('[data-action="undo"]'),count=page.locator('[data-action="move-count"]');
  const bottles=()=>page.locator('[data-action="bottle"]').evaluateAll(bs=>bs.map(b=>b.getAttribute('aria-label')));
  const initial=await bottles();
  const before={undoVisible:await undo.isVisible(),undoEnabled:await undo.isEnabled(),countVisible:await count.isVisible()};
  await page.locator('[data-action="bottle"][data-index="0"]').click();await page.locator('[data-action="bottle"][data-index="2"]').click();
  const enabled=await undo.isEnabled(),moved=await bottles();
  if(enabled)await undo.click();
  const restored=await bottles();
  assert.ok(before.undoVisible&&enabled);assert.notDeepEqual(initial,moved);assert.deepEqual(restored,initial);
  const result={at:new Date().toISOString(),archive,before,afterMoveUndoEnabled:enabled,restored:true};
  await mkdir('evidence',{recursive:true});await writeFile('evidence/original-memora-audit.json',JSON.stringify(result,null,2));console.log(result);
} finally {if(browser)await browser.close();if(server)await server.close();if(path.dirname(root)===os.tmpdir()&&path.basename(root).startsWith('patchscope-original-'))await rm(root,{recursive:true,force:true});}
