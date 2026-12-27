import { useEffect, useState } from 'react';
import type { Players as List } from '../game/types.ts';
import { grantRealm, listPlayers, revokeRealm } from '../game/api.ts';
import { Confirm } from './Confirm.tsx';
import { Message } from './Message.tsx';

// Owner only. Hiding it is a convenience: the server refuses everyone else.
export function Players() {
  const [list, setList] = useState<List>();
  // What became of the last change, shown on the player it was about.
  const [said, setSaid] = useState({ id: '', ok: '', bad: '' });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    listPlayers().then(setList, (e: Error) => setError(e.message));
  }, []);

  const change = async (id: string, action: () => Promise<unknown>, done: string) => {
    if (busy) return;
    setBusy(true);
    setSaid({ id, ok: '', bad: '' });
    try {
      await action();
      setList(await listPlayers());
      setSaid({ id, ok: done, bad: '' });
    } catch (e) {
      setSaid({ id, ok: '', bad: (e as Error).message });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="card players">
      <h3>Players</h3>
      <p className="muted">Open or close a realm for one player. The first realm is open to everyone. A realm you remove stays closed, its trial too, until you grant it again.</p>
      <Message text={error} />
      {list?.players.length === 0 && <p className="muted">No players yet. Invite one above.</p>}
      <ul>
        {list?.players.map((p) => (
          <li key={p.id}>
            <div className="member">
              <strong>{p.username}</strong>
              {list.realms.map((r) => {
                const record = p.realms.find((h) => h.id === r.id);
                const held = record && record.how !== 'removed' ? record : undefined;
                // One button for both, so focus stays on it when the realm opens or closes.
                return (
                  <div key={r.id} className="access">
                    <span>{r.name}<span className="muted">{held ? (held.how === 'trial' ? 'Passed the trial' : 'Granted by you') : record ? 'Removed by you' : 'Closed'}</span></span>
                    <Confirm
                      armed="Confirm"
                      gold={!held}
                      label={`${held ? 'Remove' : 'Grant'} ${r.name} for ${p.username}`}
                      armedLabel={`Confirm: ${held ? 'remove' : 'grant'} ${r.name} for ${p.username}`}
                      onConfirm={() => change(
                        p.id,
                        () => (held ? revokeRealm : grantRealm)(p.id, r.id),
                        `${r.name} ${held ? 'closed' : 'opened'} for ${p.username}.`,
                      )}
                    >
                      {held ? 'Remove' : 'Grant'}
                    </Confirm>
                  </div>
                );
              })}
              <Message text={said.id === p.id ? said.ok : ''} className="said" role="status" />
              <Message text={said.id === p.id ? said.bad : ''} />
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
