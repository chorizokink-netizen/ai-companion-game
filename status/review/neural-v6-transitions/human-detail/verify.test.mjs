import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, statSync } from 'node:fs';
const path = (p) => new URL(p, import.meta.url);
const read = (p) => JSON.parse(readFileSync(path(p), 'utf8'));
test('Neural v6 natural-detail review media stays complete and within continuity thresholds', () => {
  const clips=read('./decoded-checks.json');
  const audit=read('./frame-audit.json');
  const faces=['mira-1','mira-2','mira-3','marko-1','marko-2','marko-3'];
  assert.equal(Object.keys(clips).length, 12);
  for(const id of faces) {
    const sheet=readFileSync(path(`./${id}-before-after.webp`));
    assert.equal(sheet.toString('ascii', 8, 12), 'WEBP');
    for (const variant of ['', '-night']) {
      const file=id+variant+'-listen.mp4';
      const row=clips[file];
      assert.equal(row.decoded_frames, 1500);
      assert.equal(row.duration, 60);
      assert.ok(row.loop_luma_mae_8bit >= 0 && row.loop_luma_mae_8bit < 2.5);
      assert.ok([15,18].includes(row.source_blink_count));
      assert.ok(audit[file].max_xy_warp.every(v => v>=0 && v<2.2));
      assert.equal(statSync(path('./listening/'+file)).size, audit[file].size);
    }
  }
});
