import type { Address } from '../../shared/types';

const codes = 'AF AL DZ AD AO AG AR AM AU AT AZ BS BH BD BB BY BE BZ BJ BT BO BA BW BR BN BG BF BI KH CM CA CV CF TD CL CN CO KM CG CD CR CI HR CU CY CZ DK DJ DM DO EC EG SV GQ ER EE SZ ET FJ FI FR GA GM GE DE GH GR GD GT GN GW GY HT HN HK HU IS IN ID IR IQ IE IL IT JM JP JO KZ KE KI KW KG LA LV LB LS LR LY LI LT LU MO MG MW MY MV ML MT MH MR MU MX FM MD MC MN ME MA MZ MM NA NR NP NL NZ NI NE NG KP MK NO OM PK PW PS PA PG PY PE PH PL PT PR QA RO RU RW KN LC VC WS SM ST SA SN RS SC SL SG SK SI SB SO ZA KR SS ES LK SD SR SE CH SY TW TJ TZ TH TL TG TO TT TN TR TM TV UG UA AE GB US UY UZ VU VA VE VN YE ZM ZW'.split(' ');
const names = new Intl.DisplayNames('en', { type: 'region' });
export const countries = codes.map((c) => names.of(c)!).sort((a, b) => a.localeCompare(b));

/** The six address fields, for a form with class "f". `onChange` gets only what changed. */
export function AddressFields({ value: a, onChange }: { value: Address; onChange: (x: Partial<Address>) => void }) {
  const field = (k: keyof Address, label: string, wide = false, placeholder = '') => <label className={wide ? 'c6' : ''}>{label}<input value={a[k]} onChange={(e) => onChange({ [k]: e.target.value })} placeholder={placeholder} maxLength={120} autoComplete="off" /></label>;
  return <>
    {field('street', 'Street address', true, 'House, road or building')}
    {field('street2', 'Street address line 2', true, 'Apartment, suite, floor (optional)')}
    {field('city', 'City')}{field('state', 'State, province or division')}{field('zip', 'ZIP or postal code')}
    <label>Country<select value={a.country} onChange={(e) => onChange({ country: e.target.value })}>
      <option value="">Choose a country</option>{a.country && !countries.includes(a.country) && <option>{a.country}</option>}{countries.map((c) => <option key={c}>{c}</option>)}
    </select></label>
  </>;
}
