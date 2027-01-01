import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=path=>readFileSync(new URL('../'+path,import.meta.url),'utf8');

test('Quod public contact addresses match the active mailboxes',()=>{
  const feedback=read('feedback.html'),privacy=read('privacy.html');
  assert.match(feedback,/href="mailto:hello@usequod\.com" id="feedback-recipient"/);
  assert.match(feedback,/href="mailto:hello@usequod\.com\?subject=/);
  for(const name of ['privacy','support','security'])assert.ok(privacy.includes('href="mailto:'+name+'@usequod.com"'));
  assert.doesNotMatch(privacy+feedback,/@(gmail\.com|mathematik\.uni-regensburg\.de)/);
});
test('Alias redirects preserve the original Pages workspace and sensitive files stay outside the release',()=>{
  const build=read('accounts/build.mjs');
  const redirects=build.slice(build.indexOf("files.set('_redirects'"),build.indexOf('for(const [name,data] of files)'));
  assert.match(redirects,/https:\/\/app\.usequod\.com\/ https:\/\/usequod\.com\/app 302/);
  assert.doesNotMatch(redirects,/pages\.dev/);
  assert.doesNotMatch(build,/\.asc|\.pgp|SERVICE_ROLE|upload_secret|ops\//);
  assert.match(build,/include:\['\/api\/quod-snapshot'\]/);
});
