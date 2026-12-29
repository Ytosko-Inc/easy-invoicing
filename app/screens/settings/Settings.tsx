import { useEffect } from 'react';
import { Navigate, useNavigate, useParams } from 'react-router';
import type { Settings as All } from '../../../shared/types';
import { useGet } from '../../api';
import { useTitle } from '../../title';
import { Seg, Wait } from '../../ui/ui';
import Business from './Business';
import { useChanged, type PartName } from './draft';
import Profile from './Profile';
import Sending from './Sending';
import SignatureTab from './Signature';
import './settings.css';
import Texts from './Texts';

const tabs = { profile: ['Your profile', Profile], business: ['Business', Business], texts: ['Email texts', Texts], signature: ['Signature', SignatureTab], sending: ['Sending', Sending] } as const;
type Tab = keyof typeof tabs;
const partsOf = (t: Tab): PartName[] => (t === 'sending' ? ['sending', 'keys'] : [t]);

export default function Settings() {
  const tab = (useParams().tab ?? '') as Tab, known = Object.hasOwn(tabs, tab), go = useNavigate(), q = useGet<All>('/settings'), changed = useChanged();
  useTitle(known ? `${tabs[tab][0]}, settings` : null);
  useEffect(() => { document.querySelector('.settabs [aria-pressed=true]')?.scrollIntoView({ block: 'nearest', inline: 'center' }); }, [tab]);
  if (!known) return <Navigate to="/settings/business" replace />;
  const Page = tabs[tab][1];
  return <div className="pad"><div className="top" style={{ marginBottom: 20 }}><h1>Settings</h1></div>
    <div className="settabs"><Seg label="Settings pages" value={tab} onChange={(t) => go(`/settings/${t}`)} options={(Object.keys(tabs) as Tab[]).map((t) => [t, partsOf(t).some(changed) ? <span className="dot">{tabs[t][0]}<span className="vh"> (not saved yet)</span></span> : tabs[t][0]])} /></div>
    <Wait of={q}>{q.data && <Page s={q.data} />}</Wait>
  </div>;
}
