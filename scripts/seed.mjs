// Fills the LOCAL database with made-up clients and invoices, including one very big client. Run `npm run db:setup` first.
import postgres from 'postgres';

const sql = postgres('postgresql://postgres:postgres@127.0.0.1:54322/postgres', { onnotice: () => {} });
const DAY = 864e5, iso = (t) => new Date(t).toISOString().slice(0, 10), plus = (d, n) => iso(Date.parse(d) + n * DAY), today = iso(Date.now());
if ((await sql`select 1 from invoice.orgs where unit = 'EXS'`).length) { console.log('The example data is there already'); process.exit(); }
let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647, code = () => [...crypto.getRandomValues(new Uint8Array(18))].map((b) => b.toString(36)).join('').slice(0, 24);
const marks = { studio: 'M2 24a22 22 0 0 1 44 0zM2 27h44a22 22 0 0 1-44 0z', north: 'M4 44V4h9l22 26V4h9v40h-9L13 18v26z', flask: 'M17 4h14v14l13 22a4 4 0 0 1-3 6H7a4 4 0 0 1-3-6l13-22z', harbour: 'M4 30h40l-7 14H11zM22 4h4v22h-4zM28 8l14 16H28z', leaf: 'M6 42C4 18 18 5 44 4c0 26-12 40-32 38l8-16-14 16z', kite: 'M24 2l20 20-20 24L4 22z' };
const logo = (k, c, t) => 'data:image/svg+xml,' + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${66 + t.length * 17} 48" width="${66 + t.length * 17}" height="48"><path fill="${c}" d="${marks[k]}"/><text x="60" y="34" font-family="Georgia,serif" font-size="29" fill="${c}">${t}</text></svg>`);
const addr = (street, street2, city, state, zip, country) => ({ street, street2, city, state, zip, country });

const put = (part, value) => sql`insert into invoice.settings (part, value) values (${part}, ${sql.json(value)}) on conflict (part) do nothing`;
await put('profile', { name: 'Robin Sample', email: 'owner@example.com' });
await put('business', { business: 'Sample Business', name: 'Robin Sample', ...addr('1 Example Road', '', 'Sampletown', 'Example State', '10000', 'Bangladesh'), reply: 'hello@example.com' });
await put('sending', { zone: 'Asia/Dhaka', time: '10:00', domain: 'example.com', local: 'billing' });
await put('signature', { name: 'Robin Sample', line: 'SAMPLE BUSINESS · FOUNDER', email: 'hello@example.com', phones: [{ label: 'Work', number: '+1 555 0100', note: 'calls only' }], website: { text: 'www.example.com', url: 'https://example.com' } });
const methods = [];
for (const m of [['bank', 'Dutch-Bangla Bank', 'Robin Sample', '000 000 0000', 'Sample Branch', '', 'XXXXBDDH', '000000000', null], ['bank', 'City Bank', 'Robin Sample', '1111 0000 1111', 'Example Branch', '', 'YYYYBDDH', '111111111', null], ['wallet', 'bKash', 'Robin Sample', '01XXX-XXXXXX', '', 'Personal', '', '', null], ['cash', 'Cash', '', '', '', '', '', '', 'BDT']])
  methods.push((await sql`insert into invoice.methods (type, name, holder, number, branch, kind, swift, routing, currency) values ${sql(m)} returning id`)[0].id);

const { defaultTexts } = await import('../shared/mail/texts.ts').catch(() => ({ defaultTexts: null }));
if (!defaultTexts) throw new Error('Run with Node 22.18 or newer');

const orgs = [];
async function org(name, unit, currency, terms, k, c, a, people, items) {
  const id = (await sql`insert into invoice.orgs (name, unit, currency, terms, address, logo) values (${name}, ${unit}, ${currency}, ${terms}, ${sql.json(a)}, ${logo(k, c, name)}) returning id`)[0].id;
  const pid = []; for (const [n, e] of people) pid.push((await sql`insert into invoice.people (org_id, name, email) values (${id}, ${n}, ${e}) returning id`)[0].id);
  for (const [n, d, p] of items) await sql`insert into invoice.items (org_id, name, details, price) values (${id}, ${n}, ${sql.json(d)}, ${p})`;
  const o = { id, unit, currency, terms, people: { to: pid.filter((_, i) => people[i][2] === 'to'), cc: pid.filter((_, i) => people[i][2] === 'cc'), bcc: pid.filter((_, i) => people[i][2] === 'bcc') }, person: { id: pid[0], name: people[0]?.[0], email: people[0]?.[1] }, items, n: {}, snap: { name, unit, currency, address: a, logo: logo(k, c, name) } };
  if (items.length) orgs.push(o); return o;
}
await org('Example Studio', 'EXS', 'GBP', 14, 'studio', '#0F766E', addr('12 Sample Street', 'Floor 2', 'London', 'Greater London', 'SE1 0AA', 'United Kingdom'), [['Alex Morgan', 'alex@example.com', 'to'], ['Accounts team', 'accounts@example.com', 'cc'], ['Priya Shah', 'priya@example.com', '']], [['Website design', ['Landing page', 'Five inner pages', 'Contact form'], 85000], ['Automation setup', ['Lead form to CRM', 'Email alerts'], 5000], ['Monthly support', ['Fixes and small changes'], 12000]]);
await org('Northwind Ltd', 'NWL', 'USD', 14, 'north', '#7C3AED', addr('400 Example Avenue', 'Suite 210', 'Austin', 'Texas', '78701', 'United States'), [['Sam Rivera', 'sam@example.org', 'to']], [['API integration', ['Orders to accounting', 'Error alerts'], 60000], ['Hosting', ['Server and backups'], 4500]]);
await org('Sample Labs', 'SML', 'BDT', 7, 'flask', '#B45309', addr('House 1, Road 2', '', 'Dhaka', 'Dhaka Division', '1207', 'Bangladesh'), [['Nadia Rahman', 'nadia@example.net', 'to'], ['Finance', 'finance@example.net', 'bcc']], [['Dashboard', ['Sales view', 'Stock view'], 4500000], ['Training', ['Two online sessions'], 2000000]]);
const big = await org('Harbour Goods', 'HBR', 'USD', 30, 'harbour', '#1D4ED8', addr('88 Placeholder Road', '', 'Toronto', 'Ontario', 'M5V 2T6', 'Canada'), [['Jo Tremblay', 'jo@example.com', 'to']], [['Online shop', ['Product pages', 'Checkout'], 140000], ['Shop support', ['Weekly checks'], 18000]]);
await org('Greenfield Clinic', 'GFC', 'EUR', 14, 'leaf', '#15803D', addr('5 Test Street', '', 'Dublin', 'Leinster', 'D02 X285', 'Ireland'), [['Aoife Byrne', 'aoife@example.com', 'to'], ['Reception', 'desk@example.com', 'cc']], [['Booking system', ['Calendar', 'Reminders'], 110000], ['Monthly care', ['Updates and backups'], 15000]]);

const rate = { USD: 1, BDT: 125.41, GBP: 0.7828, EUR: 0.9364, INR: 93.53 };
for (let i = 0, d = plus(today, -1270); d < plus(today, -6); i++, d = plus(d, 6 + Math.floor(rnd() * 13))) {
  const o = orgs[Math.floor(rnd() * orgs.length)], lines = [o.items[0], ...o.items.slice(1).filter(() => rnd() > 0.5)].map((t, k) => ({ name: t[0], details: t[1], qty: k ? 1 + Math.floor(rnd() * 4) : 1, price: Math.round((t[2] * (0.6 + rnd() * 0.9)) / 500) * 500 }));
  const total = lines.reduce((a, l) => a + l.qty * l.price, 0), y = +d.slice(0, 4), n = (o.n[y] = (o.n[y] ?? 0) + 1), due = plus(d, o.terms), number = `INV${o.unit}${y}${String(n).padStart(3, '0')}`; let paid = plus(d, 3 + Math.floor(rnd() * (o.terms + 4))), status = 'paid', received = total;
  if (paid > today || (d > plus(today, -45) && rnd() > 0.45)) { status = i % 3 ? 'unpaid' : 'part'; paid = null; received = status === 'part' ? Math.round(total * 0.4) : 0; } if (i === 31 || i === 77) { status = 'cancelled'; paid = null; received = 0; } if (i === 90) { status = 'refunded'; received = 0; }
  const content = { lines, discount: null, tax: null, style: i % 3 ? 'line' : 'band', methodId: methods[i % 4 ? 0 : 2], po: i % 2 ? '' : 'PO-' + (1000 + i), note: '', terms: o.terms, issueDate: null, sender: { name: 'Robin Sample', local: 'billing' } };
  const id = (await sql`insert into invoice.invoices ${sql({ code: code(), org_id: o.id, number, status, people: sql.json(o.people), content: sql.json(content), texts: sql.json(defaultTexts), currency: o.currency, total, received, issued_on: d, due_on: due, paid_on: status === 'paid' ? paid : null, cancelled_on: status === 'cancelled' ? plus(d, 2) : null, refunded_on: status === 'refunded' ? plus(d, 20) : null, sent_at: d + 'T04:00:00Z', created_at: d + 'T03:00:00Z', search: `${number} ${o.snap.name} ${content.po} ${lines.map((l) => l.name).join(' ')}`.toLowerCase(),
    snapshot: sql.json({ org: o.snap, person: o.person, business: { business: 'Sample Business', name: 'Robin Sample', ...addr('1 Example Road', '', 'Sampletown', 'Example State', '10000', 'Bangladesh'), reply: 'hello@example.com', phone: '', tax: '' }, method: { id: methods[0], type: 'bank', name: 'Dutch-Bangla Bank', holder: 'Robin Sample', number: '000 000 0000', branch: 'Sample Branch', kind: '', swift: 'XXXXBDDH', routing: '000000000', currency: null } }) })} returning id`)[0].id;
  if (received || status === 'refunded') await sql`insert into invoice.payments (invoice_id, on_date, amount, method_id, rates) values (${id}, ${paid ?? plus(d, 3)}, ${received || total}, ${methods[0]}, ${sql.json(rate)})`;
  if (status === 'refunded') await sql`insert into invoice.payments (invoice_id, on_date, amount, method_id, rates) values (${id}, ${plus(d, 20)}, ${-total}, ${methods[0]}, ${sql.json(rate)})`;
  for (const [t, at] of [['Created', '03:00'], [`Sent to ${o.person.name}`, '04:00'], ['Delivered', '04:01']]) await sql`insert into invoice.events (invoice_id, at, text) values (${id}, ${d + 'T' + at + ':00Z'}, ${t})`;
  if (status === 'paid') await sql`insert into invoice.events (invoice_id, at, text) values (${id}, ${paid + 'T06:05:00Z'}, 'Paid, email sent')`;
}
for (const o of orgs) { for (const [y, n] of Object.entries(o.n)) await sql`insert into invoice.counters values (${o.id}, ${+y}, ${n + 1})`; await sql`update invoice.orgs set last_people = ${sql.json(o.people)}, last_used = (select max(sent_at) from invoice.invoices where org_id = ${o.id}) where id = ${o.id}`; await sql`update invoice.people set last_used = now() where org_id = ${o.id}`; await sql`update invoice.items set last_used = now() where org_id = ${o.id}`; }
await sql`insert into invoice.rates values (${today}, ${sql.json(rate)}) on conflict do nothing`;

// a very big client, and a long list of clients
const things = 'shelf table desk bench stool chair cabinet mirror lamp tray box frame rack door panel crate ladder planter board hook'.split(' '), stuff = 'Oak Pine Walnut Steel Brass Bamboo Glass Marble Teak Copper'.split(' '), sizes = [20, 30, 40, 50, 60, 80, 90, 100, 120, 150, 180, 200]; let c = 1;
const items = things.flatMap((t, i) => stuff.flatMap((x, j) => sizes.map((z) => ({ org_id: big.id, name: `${x} ${t}, ${z} cm`, details: [`SKU HG-${String(c++).padStart(5, '0')}`], price: (8 + ((i * 7 + j * 11) % 60) + z / 2) * 100 }))));
await sql`insert into invoice.items (org_id, name, details, price) select ${big.id}::uuid, x->>'name', x->'details', (x->>'price')::bigint from jsonb_array_elements(${sql.json(items)}) x`;
const first = 'Ava Ben Cara Dan Ella Finn Gita Hugo Iris Jack Kira Leo Mina Noah Omar Pia Quinn Rosa Seth Tara Uma Vera Will Yara Zane Amir Bela Chen Dina Emil Fay Gus Hana Ivan Jade Karl Lena Milo Nora Otto Paul Rita Sami Theo Wren'.split(' '), last = 'Adler Brook Costa Dutta Evans Frost Grant Hasan Irwin Jones Khan Lopez Moore Novak Olsen Patel Quist Reyes Smith Tanaka Usman Vance Wolfe Young Zaman Bauer Clark Doyle Ellis Faria'.split(' ');
const people = last.flatMap((g) => first.map((f) => ({ name: `${f} ${g}`, email: `${f}.${g}@example.com`.toLowerCase() }))); people.push({ name: 'John Doe', email: 'john.doe@example.com' }, { name: 'John Doe', email: 'john.doe.sales@example.com' });
await sql`insert into invoice.people (org_id, name, email) select ${big.id}::uuid, x->>'name', x->>'email' from jsonb_array_elements(${sql.json(people)}) x`;
const A = 'Maple Cedar Willow Aspen Birch Juniper Laurel Hazel Rowan Elder Poplar Alder Linden Myrtle Sorrel Fennel Clover Bramble Thistle Heather'.split(' '), B = 'Trading Foods Media Logistics Clinic Books Studio Hotels Energy Imports Partners Robotics Workshop Kitchens Gardens'.split(' '), K = Object.keys(marks), C = ['#0F766E', '#7C3AED', '#B45309', '#1D4ED8', '#BE185D', '#15803D'], P = [['Lisbon', 'Portugal'], ['Chittagong', 'Bangladesh'], ['Leeds', 'United Kingdom'], ['Denver', 'United States'], ['Pune', 'India'], ['Perth', 'Australia']];
for (const [j, b] of B.entries()) for (const [i, a] of A.entries()) { const n = i + j * 20, p = P[n % 6]; await org(`${a} ${b}`, (a.slice(0, 3) + b.slice(0, 2)).toUpperCase(), ['EUR', 'BDT', 'GBP', 'USD', 'INR', 'USD'][n % 6], 14, K[n % 6], C[n % 6], addr('1 Sample Road', '', p[0], '', '0000', p[1]), [[`Contact ${n + 1}`, `contact${n + 1}@example.com`, 'to']], []); }
console.log('Added', (await sql`select (select count(*) from invoice.orgs) o, (select count(*) from invoice.people) p, (select count(*) from invoice.items) i, (select count(*) from invoice.invoices) v`)[0]);
await sql.end();
