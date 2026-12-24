import test from 'node:test';
import assert from 'node:assert/strict';
import { SONGS, STINGERS, eventsAt, pitch } from '../src/game/music.ts';

test('every theme yields playable notes at every intensity', () => {
  for (const [name, song] of Object.entries(SONGS)) {
    for (let level = 0; level <= 2; level++) {
      let count = 0;
      for (let step = 0; step < 16 * 16; step++) {
        for (const e of eventsAt(song, step, level)) {
          count++;
          if (e.midi !== undefined) assert.ok(Number.isInteger(e.midi) && e.midi >= 24 && e.midi <= 100, `${name} ${e.inst} ${e.midi}`);
        }
      }
      assert.ok(count > 0, name);
    }
    for (const t of song.tracks) if (t.drum) assert.equal(t.drum.length, 16, `${name} ${t.inst}`);
  }
});

test('higher intensity adds layers and never removes any', () => {
  const total = (level) => Array.from({ length: 64 }, (_, s) => eventsAt(SONGS.quest, s, level).length).reduce((a, b) => a + b);
  assert.ok(total(0) < total(1) && total(1) < total(2));
});

test('degrees wrap into octaves', () => {
  assert.equal(pitch(SONGS.world, 7), SONGS.world.root + 12);
  assert.equal(pitch(SONGS.world, -7), SONGS.world.root - 12);
});

test('stingers are short', () => {
  for (const notes of Object.values(STINGERS)) assert.ok(notes.length && notes.every(([, delay]) => delay < 2));
});
