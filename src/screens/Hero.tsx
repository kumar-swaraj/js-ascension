import type { ChangeEvent } from 'react';
import type { User } from '../game/types.ts';
import { useState } from 'react';
import { HEROES, REBIRTH_LEVEL, activeStreak, initialState, levelOf, reincarnate, respawn, xpBonus } from '../game/engine.ts';
import { BY_TOPIC, REGIONS } from '../game/data.ts';
import { Avatar, HeroPicker } from '../components/Overlays.tsx';
import { Lock, Trophy } from 'lucide-react';
import { TROPHIES, useGame } from '../game/store.ts';
import { parseSave } from '../game/save.ts';
import { Confirm } from '../components/Confirm.tsx';
import { Crest, PersonaCard } from '../components/Armory.tsx';
import { PERSONAS, personaOf, withPersona } from '../game/personas.ts';
import { ChangePassword } from '../components/ChangePassword.tsx';
import { Invites } from '../components/Invites.tsx';

export function Hero({ user, onSignOut }: { user: User; onSignOut: () => Promise<boolean> }) {
  const { username } = user;
  const [signOutError, setSignOutError] = useState('');
  const { state, update } = useGame();
  const persona = personaOf(state.avatar, username);
  const [message, setMessage] = useState('');
  const level = levelOf(state.xp);
  const wipe = (topicIds: string[], regionId: string | null, name: string) => {
    update((s) => respawn(s, topicIds.flatMap((id) => BY_TOPIC[id]!.map((q) => q.id)), topicIds, regionId));
    setMessage(`${name} respawned.`);
  };

  const exportSave = () => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([JSON.stringify(state)], { type: 'application/json' }));
    a.download = 'js-ascension-save.json';
    a.click();
    URL.revokeObjectURL(a.href);
  };

  const importSave = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const data = parseSave(await file.text());
      update(() => data);
      setMessage('Save loaded.');
    } catch (err) {
      setMessage(`Could not load: ${(err as Error).message}`);
    }
  };

  return (
    <>
      <p className="toast-line" role="status">{message}</p>
      <div className="card">
        <div className="row">
          {persona ? <Crest persona={persona} /> : <Avatar cls={state.avatar.cls} />}
          <div className="grow">
            <h1 key={persona?.username} className="swap">{state.avatar.name || HEROES[state.avatar.cls].name}</h1>
            <p className="muted">{HEROES[state.avatar.cls].name} · Life {state.rebirths + 1}{state.rebirths > 0 && ` · +${Math.round(xpBonus(state.rebirths) * 100)}% XP`}</p>
          </div>
          <input type="search" aria-label="Hero name" placeholder="Name your hero" maxLength={20} value={state.avatar.name} onChange={(e) => update((s) => ({ ...s, avatar: { ...s.avatar, name: e.target.value } }))} />
        </div>
        <h3 id="persona-title">Persona</h3>
        <p className="muted">Who you look like and whose world you stand in. Progress and class stay.</p>
        <div className="roster persona-pick" role="group" aria-labelledby="persona-title">
          {PERSONAS.map((p) => (
            <button key={p.username} type="button" className="roster-card" aria-pressed={persona === p} onClick={() => update((s) => ({ ...s, avatar: withPersona(s.avatar, username, p) }))}>
              <Crest persona={p} />
              <strong>{p.name}</strong>
            </button>
          ))}
        </div>
        <h3>Transmigrate</h3>
        <p className="muted">Change your class. All progress comes with you.</p>
        <HeroPicker value={state.avatar.cls} onPick={(cls) => update((s) => ({ ...s, avatar: { ...s.avatar, cls, chosen: true } }))} />
      </div>
      {persona && <PersonaCard persona={persona} />}
      <div className="card">
        <h3>Respawn</h3>
        <p className="muted">Forget a region or a topic and play it fresh. XP and trophies stay.</p>
        {REGIONS.map((r) => (
          <details key={r.id}>
            <summary>{r.name}</summary>
            <div className="row respawn">
              <Confirm armed={`Confirm: wipe all of ${r.name}`} onConfirm={() => wipe(r.topics.map((t) => t.id), r.id, r.name)}>Whole region and its boss</Confirm>
              {r.topics.map((t) => <Confirm key={t.id} armed={`Confirm: wipe ${t.name}`} onConfirm={() => wipe([t.id], null, t.name)}>{t.name}</Confirm>)}
            </div>
          </details>
        ))}
        <h3>Reincarnate</h3>
        <p className="muted">Start a new life at level 1. Mastery, bosses, XP, power-ups, passed Forge challenges, the Nemesis board, best combo and nemeses slain all reset, and this cannot be undone. Trophies, hero and interview history stay, and each life earns 10% more XP (up to 50%).</p>
        <Confirm className="btn" disabled={level < REBIRTH_LEVEL} armed="Confirm: begin a new life" onConfirm={() => { update(reincarnate); setMessage('Reincarnated. A new life begins.'); }}>
          {level < REBIRTH_LEVEL ? `Unlocks at level ${REBIRTH_LEVEL}` : 'Reincarnate'}
        </Confirm>
      </div>
      <div className="card">
        <p className="eyebrow">Trophy room</p>
        <h1>{Object.keys(state.trophies).length} / {TROPHIES.length}</h1>
        <p className="muted">Best combo {state.bestCombo} · Streak {activeStreak(state)} day(s) · Nemeses slain {state.slain}</p>
      </div>
      <div className="zones">
        {TROPHIES.map((t) => (
          <div key={t.id} className={`zone trophy ${t.tier} ${state.trophies[t.id] ? 'earned' : ''}`}>
            <strong>{state.trophies[t.id] ? <Trophy role="img" aria-label="Earned" /> : <Lock role="img" aria-label="Locked" />} {t.name}</strong>
            <span className="muted">{t.desc}</span>
            <span className="pill">{t.tier}</span>
          </div>
        ))}
      </div>
      <div className="card">
        <h3>Your save</h3>
        <p className="muted">Signed in as {username}.</p>
        <button className="btn" onClick={async () => { setSignOutError(''); if (!(await onSignOut())) setSignOutError('Could not sign out: the server is not reachable.'); }}>Sign out</button>
        <p className="nudge" role="alert">{signOutError}</p>
        <ChangePassword user={user} />
        <p className="muted">Saved to your account, with a copy in this browser. Export it to back it up or move it.</p>
        <div className="row">
          <button className="btn" onClick={exportSave}>Export</button>
          <label className="btn">Import<input type="file" accept="application/json" className="sr-only" onChange={importSave} /></label>
          <Confirm className="btn ghost" armed="Click again to erase everything" onConfirm={() => { update(initialState); setMessage('Progress erased.'); }}>Reset progress</Confirm>
        </div>
      </div>
      {user.owner && <Invites />}
    </>
  );
}
