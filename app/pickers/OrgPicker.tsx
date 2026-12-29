import type { OrgRow, Page } from '../../shared/types';
import { api, qs } from '../api';
import { Picker } from '../ui/Picker';
import { Hit, OrgLogo } from '../ui/ui';

/**
 * Choose one organization. For a filter, give `value` (the chosen name) and `onAll` (adds the row "All organizations").
 *
 *   <OrgPicker placeholder="Any organization" value={org?.name} onPick={(o) => a.set({ org: o.id, page: 1 })} onAll={org ? () => a.set({ org: '' }) : undefined} />
 */
export function OrgPicker({ onPick, onAll, onNew, value, placeholder = 'Search organizations' }: {
  onPick: (o: OrgRow) => void; onAll?: () => void; /** Adds "New organization" as the last row; gets the typed text. */ onNew?: (typed: string) => void; value?: string; placeholder?: string;
}) {
  return <Picker<OrgRow> word="organizations" placeholder={placeholder} value={value} onPick={onPick}
    load={(q, page) => api<Page<OrgRow>>(`/orgs${qs({ q, page, size: 30 })}`)}
    extra={onAll ? () => ({ label: 'All organizations', run: onAll }) : onNew ? (q) => ({ label: q ? `Add "${q}" as a new organization` : 'New organization', run: () => onNew(q) }) : undefined}
    row={(o, q) => <><OrgLogo org={o} size={34} /><span className="tx"><b><Hit text={o.name} q={q} /></b><small><Hit text={o.unit} q={q} />{o.city && `, ${o.city}`}</small></span></>} />;
}
