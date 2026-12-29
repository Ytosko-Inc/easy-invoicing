import { countries } from '../../../shared/countries';
import type { Address } from '../../../shared/types';

/** The six address inputs, for inside a `.f` grid. Autofill is off: the browser would offer your own address, not the client's. */
export default function AddressFields({ value, onChange }: { value: Address; onChange: (changed: Partial<Address>) => void }) {
  const input = (k: keyof Address, label: string, placeholder = '', wide = '') => <label className={wide}>{label}<input name={`client-${k}`} value={value[k]} placeholder={placeholder} maxLength={200} autoComplete="off" data-1p-ignore data-lpignore="true" onChange={(e) => onChange({ [k]: e.target.value })} /></label>;
  return <>
    {input('street', 'Street address', 'House, road or building', 'c6')}
    {input('street2', 'Street address line 2', 'Apartment, suite, floor (optional)', 'c6')}
    {input('city', 'City')}{input('state', 'State, province or division')}{input('zip', 'ZIP or postal code')}
    <label>Country<select name="client-country" value={value.country} autoComplete="off" onChange={(e) => onChange({ country: e.target.value })}>
      <option value="">Choose a country</option>{value.country && !countries.includes(value.country) && <option>{value.country}</option>}{countries.map((c) => <option key={c}>{c}</option>)}
    </select></label>
  </>;
}
