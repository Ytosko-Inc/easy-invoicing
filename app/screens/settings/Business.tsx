import type { Settings } from '../../../shared/types';
import { AddressFields } from '../../ui/Address';
import { art } from '../../ui/art';
import { SaveRow } from '../../ui/ui';
import { usePart } from './draft';
import { Section } from './Section';

const keys = ['business', 'name', 'street', 'street2', 'city', 'state', 'zip', 'country', 'reply', 'phone', 'tax'] as const;
export default function Business({ s }: { s: Settings }) {
  const b = usePart('business', s.business), field = (k: (typeof keys)[number], label: string, type = 'text') => <label>{label}<input type={type} value={b.value[k]} onChange={(e) => b.set({ [k]: e.target.value })} maxLength={120} autoComplete="off" /></label>;
  return <Section title="From" text={'Shown under "From" on every invoice. Invoices you already sent stay as they are.'} picture={art.me}>
    {field('business', 'Business name')}{field('name', 'Your name')}
    <AddressFields value={b.value} onChange={b.set} />
    {field('reply', 'Email for replies', 'email')}{field('phone', 'Phone (optional)', 'tel')}{field('tax', 'Tax or BIN number (optional)')}
    <SaveRow changed={b.changed(...keys)} onSave={() => b.save(...keys)} />
  </Section>;
}
