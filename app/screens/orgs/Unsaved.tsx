import { useEffect } from 'react';
import { useBlocker } from 'react-router';
import { Dialog } from '../../ui/ui';

/** Asks before leaving a page with changes. Navigate with `{ state: { saved: true } }` after saving. */
export default function Unsaved({ when }: { when: boolean }) {
  const b = useBlocker(({ currentLocation: a, nextLocation: n }) => when && a.pathname !== n.pathname && !(n.state as { saved?: boolean } | null)?.saved);
  useEffect(() => { if (!when) return; const ask = (e: BeforeUnloadEvent) => e.preventDefault(); addEventListener('beforeunload', ask); return () => removeEventListener('beforeunload', ask); }, [when]);
  if (b.state !== 'blocked') return null;
  return <Dialog title="Leave without saving?" onClose={() => b.reset()}><p style={{ marginBottom: 20 }}>What you changed on this page is not saved yet.</p><div className="row"><button type="button" className="btn p" onClick={() => b.reset()}>Stay here</button><button type="button" className="btn d" onClick={() => b.proceed()}>Leave without saving</button></div></Dialog>;
}
