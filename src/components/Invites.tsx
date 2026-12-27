import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Copy } from 'lucide-react';
import type { Invite } from '../game/types.ts';
import { createInvite, listInvites, revokeInvite, type ApiError } from '../game/api.ts';
import { useCollapse } from '../game/motion.ts';
import { Confirm } from './Confirm.tsx';
import { Message } from './Message.tsx';

const when = (time: number) => new Date(time).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

// Owner only. Hiding it is a convenience: the server refuses everyone else.
export function Invites() {
  const [list, setList] = useState<Invite[]>();
  const [fresh, setFresh] = useState<{ id: string; link: string } | null>(null);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const card = useRef<HTMLDivElement>(null);
  const createButton = useRef<HTMLButtonElement>(null);
  const block = useCollapse(12);
  const row = useCollapse();

  useEffect(() => {
    listInvites().then(
      ({ invites }) => setList(invites),
      (e: Error) => setError(e.message),
    );
  }, []);

  const run = async (action: () => Promise<void>) => {
    setError('');
    setMessage('');
    setBusy(true);
    try {
      await action();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const create = () => {
    if (busy) return;
    run(async () => {
      const { token, ...invite } = await createInvite();
      // In the fragment, so the token is never sent to a server as part of an address.
      setFresh({ id: invite.id, link: `${window.location.origin}/#invite=${token}` });
      setList((await listInvites()).invites);
    });
  };

  // The row is about to go, and focus with it: hand it to the next row, the one before, or the top button.
  const leaveRow = (id: string) => {
    const at = list?.findIndex((i) => i.id === id) ?? -1;
    const next = list?.[at + 1] ?? list?.[at - 1];
    const button = next && card.current?.querySelector<HTMLButtonElement>(`[data-invite="${next.id}"] button`);
    (button || createButton.current)?.focus();
  };

  const revoke = (id: string) => run(async () => {
    let refused: ApiError | undefined;
    try {
      await revokeInvite(id);
    } catch (e) {
      // 409: it was used or expired meanwhile, so the list on screen is out of date.
      if ((e as ApiError).status !== 409) throw e;
      refused = e as ApiError;
    }
    const { invites } = await listInvites();
    leaveRow(id);
    setFresh((f) => (f?.id === id ? null : f));
    setList(invites);
    if (refused) throw refused;
    setMessage('Invite revoked.');
  });

  const copy = async () => {
    setError('');
    setMessage('');
    try {
      await navigator.clipboard.writeText(fresh!.link);
      setMessage('Link copied.');
    } catch {
      setError('Could not copy. Select the link and copy it yourself.');
    }
  };

  return (
    <div className="card invites" ref={card}>
      <h3>Invites</h3>
      <p className="muted">Each link makes one account. It works once, for three days.</p>
      <button ref={createButton} type="button" className="btn primary" aria-disabled={busy} onClick={create}>Create invite link</button>
      <AnimatePresence>
        {fresh && (
          <motion.div key="fresh" {...block}>
            <div className="fresh">
              <label htmlFor="invite-link">New link, shown only now</label>
              <div className="row">
                <input id="invite-link" type="text" readOnly value={fresh.link} onFocus={(e) => e.target.select()} />
                <button type="button" className="btn" onClick={copy}><Copy aria-hidden />Copy link</button>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
      <Message text={message} className="said" role="status" />
      <Message text={error} />
      {/* One box for the rows and the empty line, so the last row closes as that line opens. */}
      <div>
        <AnimatePresence initial={false}>
          {list?.length === 0 && <motion.div key="none" {...row}><p className="muted">No unused invites.</p></motion.div>}
        </AnimatePresence>
        <ul>
          <AnimatePresence initial={false}>
            {list?.map((i, n) => {
              const which = `invite ${n + 1} of ${list.length}, made ${when(i.createdAt)}`;
              return (
                <motion.li key={i.id} data-invite={i.id} {...row}>
                  <div className="invite">
                    <span>Expires {when(i.expiresAt)}<span className="muted">Made {when(i.createdAt)}</span></span>
                    <Confirm armed="Confirm" label={`Revoke ${which}`} armedLabel={`Confirm revoking ${which}`} onConfirm={() => revoke(i.id)}>Revoke</Confirm>
                  </div>
                </motion.li>
              );
            })}
          </AnimatePresence>
        </ul>
      </div>
    </div>
  );
}
