import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import type { Org, Settings } from '../../../shared/types';
import { api, refresh, useGet } from '../../api';
import { useTitle } from '../../title';
import { ic } from '../../ui/icons';
import { Loading, choosePicture, oops, toast } from '../../ui/ui';
import DetailsForm, { type Form } from './DetailsForm';

export default function NewOrganization() {
  useTitle('New organization');
  const settings = useGet<Settings>('/settings'), go = useNavigate(), [logo, setLogo] = useState<{ file: Blob; url: string } | null>(null);
  useEffect(() => () => { if (logo) URL.revokeObjectURL(logo.url); }, [logo]);
  const s = settings.data, start: Form = { name: '', unit: '', currency: 'USD', terms: 14, companyNo: '', nextCount: '1', address: { street: '', street2: '', city: '', state: '', zip: '', country: s?.business.country ?? '' } };
  const pick = async () => { try { const file = await choosePicture(); if (file) setLogo({ file, url: URL.createObjectURL(file) }); } catch (e) { oops(e); } };
  return <div className="pad">
    <div className="top"><div className="row"><Link className="ic" to="/organizations" aria-label="Back to organizations">{ic.back}</Link><h1>New organization</h1></div></div>
    {settings.isPending ? <Loading /> : <DetailsForm start={start} year={(s?.today ?? new Date().toISOString()).slice(0, 4)}
      logo={<>{logo && <img className="lw" src={logo.url} alt="The logo you chose" />}<button type="button" className="btn" onClick={pick}>{logo ? 'Change logo' : <>{ic.plus}Upload logo</>}</button>{logo && <button type="button" className="btn" onClick={() => setLogo(null)}>Remove</button>}</>}
      onSave={async (e) => {
        const o = await api<Org>('/orgs', { json: { ...start, ...e, nextCount: e.nextCount ?? 1 } });
        // The organization exists now, so a logo that fails must not stop here: a second try would find its unit code taken.
        const failed = logo && (await api(`/orgs/${o.id}/logo`, { method: 'PUT', file: logo.file }).then(() => '', (x: Error) => ` The logo was not saved: ${x.message}`));
        void refresh('/orgs'); go(`/organizations/${o.unit}/people`, { state: { saved: true } }); toast(`${o.name} created. Now add its people.${failed ?? ''}`);
      }} />}
  </div>;
}
