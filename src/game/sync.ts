// Keeps one browser's copy of a save and the database's in step. Every write names the revision it was built on;
// the server refuses one built on an older revision and sends back the latest, which then replaces this copy.
// What was here and had not been sent is set aside first, never dropped.
// No React and no DOM, so two devices can be played against the real server in a test.
import type { Save } from './types.ts';
import { covers, type Cached, type Replica } from './cache.ts';
import { initialState } from './engine.ts';
import { parseSave } from './save.ts';

export type Remote = { save: unknown; revision: number };
export type Reply = { stored: boolean; revision: number; save?: unknown; writeId?: string | null };

// A request that has not answered by then is given up, so that it cannot hold back every later write.
const TIMEOUT_MS = 15_000;

const parsed = (save: unknown) => parseSave(JSON.stringify(save));
const differs = (a: Save, b: Save) => JSON.stringify(parsed(a)) !== JSON.stringify(parsed(b));
const unsent = ({ save, synced }: Replica) => !!save.savedAt && save.savedAt !== synced;
// A server from before revisions (after a rollback) answers without one: what is known is kept.
const revisionOf = (value: unknown, otherwise: number) => (Number.isSafeInteger(value) ? (value as number) : otherwise);

// What to start from at sign-in. A copy with changes still to send is kept, and the server decides whether they
// were built on its latest revision. A new account starts fresh, with its character's name and class.
// `aside` is a copy that gives way here although it holds something the server does not.
export function openReplica(remote: Remote, cached: Cached | null, hero: Partial<Save['avatar']>, id: string): Replica & { aside?: Save } {
  const server = remote.save ? parsed(remote.save) : null;
  const revision = revisionOf(remote.revision, cached?.sync?.base ?? 0);
  let aside: Save | undefined;
  if (cached) {
    // A copy from before revisions is built on revision 0. It has something to send only if it is newer.
    const sync = cached.sync ?? { base: 0, from: 0, id, synced: server && cached.save.savedAt <= server.savedAt ? cached.save.savedAt : -1 };
    if (!server) return { save: cached.save, ...sync, base: revision, from: revision, synced: -1 };
    // Last written by code from before revisions, which may have been far behind when it did: sent only if it
    // lacks nothing the server holds.
    const behind = !cached.own && !covers(cached.save, server);
    if (!behind && cached.save.savedAt !== sync.synced) return { save: cached.save, ...sync };
    // Without a record there is no telling whether it was ever sent; and a server older than what it
    // confirmed has lost something. Only what the server's copy lacks is worth setting aside.
    if ((behind || !cached.sync || cached.save.savedAt > server.savedAt) && !covers(server, cached.save)) aside = cached.save;
  }
  const fresh = initialState();
  const save = server ?? { ...fresh, avatar: { ...fresh.avatar, ...hero } };
  return { save, base: revision, from: revision, id, synced: save.savedAt, ...(aside && { aside }) };
}

export type Link = {
  send: (save: Save, base: number, id: string, options: RequestInit) => Promise<Reply>;
  persist: (replica: Replica) => void;
  show: (save: Save) => void;
  // Sets a save aside where the player can get it back, and says whether it could.
  keep: (save: Save) => boolean;
  // A newer save from elsewhere took the place of what was here; `kept` when what was here was set aside.
  // With `oldTab`, it is the other way round: a tab running old code wrote something that was not taken.
  replaced: (kept: boolean, oldTab?: boolean) => void;
  // false once a write is in; otherwise the status it failed with, or true.
  failed: (status: boolean | number) => void;
  newId: () => string;
  timeout?: number;
};

export function createSync(initial: Replica, link: Link) {
  let now = initial;
  let flight: { save: Save; done: Promise<void> } | null = null;
  // A save taken from another tab, which sends it itself.
  let quiet: Save | null = null;
  // Said once: a tab running old code goes on writing until it is reloaded.
  let warned = false;
  // How often the server's copy has taken the place of this one.
  let replacements = 0;

  const set = (next: Replica) => {
    now = next;
    link.persist(next);
    link.show(next.save);
  };

  const adopt = (remote: Remote) => {
    const save = parsed(remote.save);
    const changed = differs(save, now.save);
    // Before anything overwrites it.
    const kept = changed && unsent(now) && link.keep(now.save);
    set({ save, base: remote.revision, from: remote.revision, id: link.newId(), synced: save.savedAt });
    if (!changed) return;
    replacements++;
    link.replaced(kept);
  };

  const send = (options?: RequestInit): Promise<void> => {
    const { save, base, id } = now;
    const landed = () => {
      if (flight?.done === done) flight = null;
    };
    const done: Promise<void> = link.send(save, base, id, { ...options, signal: AbortSignal.timeout(link.timeout ?? TIMEOUT_MS) }).then(
      (reply) => {
        const latest = !flight || flight.done === done;
        landed();
        const revision = revisionOf(reply.revision, now.base);
        if (reply.stored) {
          link.failed(false);
          // Unless something newer was learned while this was on its way.
          // The name is kept while another write under it is still unanswered.
          if (now.base === base || revision > now.base) set({ ...now, base: revision, synced: Math.max(now.synced, save.savedAt), id: flight ? now.id : link.newId() });
          return undefined;
        }
        if (now.base !== base) return push();
        // Refused in favour of a later write of ours whose answer is still on its way: nothing to take.
        if (reply.writeId === id && !latest) return undefined;
        if (!reply.save || !Number.isSafeInteger(reply.revision)) return link.failed(true);
        link.failed(false);
        return adopt({ save: reply.save, revision: reply.revision });
      },
      (e: { status?: number }) => {
        const latest = flight?.done === done;
        landed();
        if (latest) link.failed(e.status ?? true);
      },
    );
    flight = { save, done };
    return done;
  };

  // Resolves once the newest save is in the database, or the write has failed.
  const push = (options?: RequestInit): Promise<void> => {
    const { save, synced } = now;
    if (!save.savedAt || save.savedAt === synced || save === quiet) return flight?.done ?? Promise.resolve();
    // One write at a time, or the second would name a revision the first is about to replace. A closing page
    // cannot wait its turn.
    if (flight && !options?.keepalive) return flight.save === save ? flight.done : flight.done.then(() => push());
    return send(options);
  };

  // Another tab of this browser wrote the shared copy. A tab is behind when its base is older than the
  // revision at which the other was replaced from the server; otherwise both continue one line of play and
  // the newer change wins. Nothing is written back, or the two would answer each other for ever.
  const merge = (other: Replica) => {
    const behind = now.base < other.from;
    if (!behind && other.base < now.from) return;
    if (behind || other.save.savedAt > now.save.savedAt) {
      const lost = behind && unsent(now) && differs(now.save, other.save);
      const kept = lost && link.keep(now.save);
      now = { ...other, base: Math.max(now.base, other.base), from: Math.max(now.from, other.from) };
      quiet = now.save;
      link.show(now.save);
      if (lost) link.replaced(kept);
    } else if (other.base > now.base) {
      now = { ...now, base: other.base, id: other.id, synced: other.synced };
    }
  };

  // A tab still running code from before revisions wrote the shared copy. It cannot save for itself, so a
  // newer one that has everything this one has counts as played here: this tab keeps its own record and sends it.
  const foreign = (save: Save) => {
    if (save.savedAt <= now.save.savedAt) return;
    if (!covers(save, now.save)) {
      // It is behind, or wiped something: set aside, and the shared copy put right.
      const kept = link.keep(save);
      link.persist(now);
      if (!warned) link.replaced(kept, true);
      warned = true;
      return;
    }
    // It holds everything this one does, so nothing needs setting aside.
    set({ ...now, save });
  };

  return {
    current: () => now,
    push,
    edit: (save: Save) => set({ ...now, save }),
    persist: () => link.persist(now),

    // Sends the current save and says what became of it: in the database, refused because the server's was
    // newer (and now loaded), or not sent yet.
    async commit(): Promise<'saved' | 'refused' | 'unsent'> {
      const { savedAt } = now.save;
      const before = replacements;
      await push();
      if (replacements !== before) return 'refused';
      return now.synced >= savedAt ? 'saved' : 'unsent';
    },

    // The server's copy, asked for when the player comes back. Unsent changes are left for `push` to settle.
    receive(remote: Remote) {
      if (flight || !remote.save || !Number.isSafeInteger(remote.revision) || remote.revision <= now.base || unsent(now)) return;
      adopt(remote);
    },

    // What the storage event brings: the shared copy, written by another tab of this browser.
    heard(written: Cached) {
      if (written.own) merge({ save: written.save, ...written.sync! });
      else foreign(written.save);
    },
  };
}
