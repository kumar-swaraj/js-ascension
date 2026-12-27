import assert from 'node:assert/strict';
import test from 'node:test';
import { PERSONAS, personaOf, withPersona } from '../src/game/personas.ts';
import { initialState, reincarnate } from '../src/game/engine.ts';
import { parseSave } from '../src/game/save.ts';

const [first, second] = PERSONAS;
const avatar = (more = {}) => ({ cls: 'knight', name: '', chosen: true, ...more });

test('an account without a pick plays the persona it is named after', () => {
  assert.equal(personaOf(avatar(), second.username), second);
});

test('a pick wins over the account name', () => {
  assert.equal(personaOf(avatar({ persona: second.username }), first.username), second);
});

test('an unknown or damaged pick falls back to the account name', () => {
  assert.equal(personaOf(avatar({ persona: 'nobody' }), first.username), first);
  assert.equal(personaOf(avatar({ persona: 42 }), first.username), first);
  assert.equal(personaOf(avatar(), 'someone-else'), undefined);
});

test('switching renames a default hero and keeps a chosen name', () => {
  assert.equal(withPersona(avatar({ name: first.name }), first.username, second).name, second.name);
  assert.equal(withPersona(avatar(), first.username, second).name, second.name);
  assert.equal(withPersona(avatar({ name: 'Zed' }), first.username, second).name, 'Zed');
});

test('switching leaves the class alone', () => {
  assert.equal(withPersona(avatar({ cls: 'mage' }), first.username, second).cls, 'mage');
});

test('a default name left by another account or persona does not stick', () => {
  assert.equal(withPersona(avatar({ name: first.name }), second.username, PERSONAS[2]).name, PERSONAS[2].name);
  assert.equal(withPersona(avatar({ name: 'tester' }), 'tester', second).name, second.name);
});

test('a pick survives loading a save and reincarnating', () => {
  const save = { ...initialState(), avatar: avatar({ persona: second.username }) };
  assert.equal(parseSave(JSON.stringify(save)).avatar.persona, second.username);
  assert.equal(reincarnate(save).avatar.persona, second.username);
});

test('a damaged name or pick is dropped on load', () => {
  const loaded = parseSave(JSON.stringify({ ...initialState(), avatar: avatar({ name: {}, persona: 42 }) }));
  assert.equal(loaded.avatar.name, '');
  assert.equal('persona' in loaded.avatar, false);
});
