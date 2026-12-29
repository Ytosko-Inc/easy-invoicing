import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useState } from 'react';
import { MemoryRouter } from 'react-router';
import { beforeEach, expect, test, vi } from 'vitest';
import { api } from '../../app/api';
import { HelpMeWrite } from '../../app/mail/HelpMeWrite';
import { MailEditor } from '../../app/mail/MailEditor';
import { MailPreview } from '../../app/mail/MailPreview';
import { defaultSignature } from '../../shared/defaults';
import { examplePaper } from '../../shared/mail/example';
import { defaultTexts } from '../../shared/mail/texts';
import { mailValues } from '../../shared/mail/values';
import type { Mail, MailKind } from '../../shared/types';

vi.mock('../../app/api', async (real) => ({ ...(await real<typeof import('../../app/api')>()), api: vi.fn(async () => ({})), useSettings: () => ({ keys: { gemini } }) }));
let gemini: string | null = '1234';
const paper = examplePaper('sent'), values = mailValues({ paper, kind: 'sent', myName: 'Test Owner' });
let now: Mail, put: (m: Mail) => void; const seen = vi.fn();
function Box({ start = defaultTexts.sent, kind = 'sent' }: { start?: Mail; kind?: MailKind }) { const [m, set] = useState(start); now = m; put = set; return <MemoryRouter><MailEditor value={m} onChange={(x) => { seen(x); set(x); }} kind={kind} values={values} /><HelpMeWrite value={m} onChange={set} kind={kind} /></MemoryRouter>; }
beforeEach(() => { seen.mockClear(); vi.mocked(api).mockReset(); gemini = '1234'; });
const subject = () => screen.getByRole('textbox', { name: 'Subject' }), message = () => screen.getByRole('textbox', { name: 'Message' });

test('fields show as labels, and opening an editor changes nothing', () => {
  render(<Box />);
  expect(subject().textContent!.replace(/\u200b/g, '')).toBe('Invoice Invoice number from Your name'); expect(message().querySelectorAll('[data-v]')).toHaveLength(4); expect(message().textContent).not.toContain('{{'); expect(seen).not.toHaveBeenCalled();
});
test('typing gives clean HTML with fields, and never rewrites what is on the screen', () => {
  render(<Box />); const p = message().querySelector('p')!, same = message().firstChild;
  p.append(' Good day'); fireEvent.input(message());
  expect(now.body).toMatch(/^<p>Hi \{\{person\}\}, Good day<\/p>/); expect(message().firstChild).toBe(same); expect(p.isConnected).toBe(true);
  subject().append(' and\u00a0more\n'); fireEvent.input(subject()); expect(now.subject).toBe('Invoice {{number}} from {{my_name}} and more ');
});
test('line breaks survive, also the way Chrome writes them, and empty leftovers do not', () => { render(<Box />); message().innerHTML = '<p>a\nb<br>c\n</p><p></p><p>\u200bd</p>'; fireEvent.input(message()); expect(now.body).toBe('<p>a<br>b<br>c</p><p>d</p>'); });
test('an empty message is empty, not a hidden paragraph', () => { render(<Box />); message().innerHTML = '<p><br></p>'; fireEvent.input(message()); expect(now.body).toBe(''); });
test('a new text from outside is shown', () => { render(<Box />); act(() => put({ ...now, subject: 'New {{person}}', body: '<p>Other</p>' })); expect(message().innerHTML).toBe('<p>Other</p>'); expect(subject().textContent).toContain('First name'); });
test('HTML view: shows the code, cleans it, and a link to the invoice stays a link', () => {
  render(<Box start={{ ...defaultTexts.sent, body: '<p><a href="{{link}}">Open</a></p>' }} />); expect(message().querySelector('a')!.getAttribute('href')).toBe('{{link}}');
  fireEvent.click(screen.getByRole('button', { name: 'HTML' })); const code = screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'Message HTML' }); expect(code.value).toBe('<p><a href="{{link}}">Open</a></p>');
  fireEvent.change(code, { target: { value: '<p>Hi<script>alert(1)</script></p>\n<p onclick="x">B</p>' } }); expect(now.body).toBe('<p>Hi</p><p>B</p>'); expect(code.value).toContain('<script>');
  fireEvent.blur(code); expect(code.value).toBe('<p>Hi</p>\n<p>B</p>'); expect(screen.getByText(/was taken out/)).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Normal' })); expect(message().innerHTML).toBe('<p>Hi</p><p>B</p>');
});
test('the three switches', () => { render(<Box />); fireEvent.click(screen.getByLabelText('Items and total')); expect(now.show).toEqual({ frame: true, items: false, signature: true }); });
test('only fields this email can fill are offered', () => { render(<Box />); expect(screen.getByRole('button', { name: 'Due date' })).toBeTruthy(); expect(screen.queryByRole('button', { name: 'Date paid' })).toBeNull(); });

test('help me write: writes, keeps the switches, and gives the old text back', async () => {
  vi.mocked(api).mockImplementation(async () => ({ subject: 'AI {{number}}', body: '<p>AI</p>', show: { frame: true, items: true, signature: true } }) as never);
  render(<Box start={{ ...defaultTexts.sent, show: { frame: true, items: false, signature: true } }} />);
  fireEvent.click(screen.getByRole('button', { name: 'Help me write' })); fireEvent.click(await screen.findByRole('button', { name: 'Write it' }));
  await waitFor(() => expect(now.subject).toBe('AI {{number}}')); expect(now.show.items).toBe(false);
  fireEvent.click(await screen.findByRole('button', { name: /old text/ })); expect(now.subject).toBe(defaultTexts.sent.subject);
});
test('help me write: an answer for another email is not used', async () => {
  let done!: (m: unknown) => void; vi.mocked(api).mockImplementation(() => new Promise((r) => { done = r; }) as never);
  const { rerender } = render(<Box />); fireEvent.click(screen.getByRole('button', { name: 'Help me write' })); fireEvent.click(await screen.findByRole('button', { name: 'Write it' })); await waitFor(() => expect(done).toBeTruthy());
  rerender(<Box kind="paid" />); await act(async () => done({ subject: 'wrong', body: '<p>wrong</p>' })); expect(now.subject).not.toBe('wrong');
});
test('without a key the reason is shown', async () => {
  gemini = null; render(<Box />);
  expect(await screen.findByRole('link', { name: /Gemini key/ })).toBeTruthy(); expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Help me write' }).disabled).toBe(true);
});

test('preview: people, subject, file name, and a frame that can not run scripts', () => {
  const p = (n: number) => ({ id: String(n), name: `Person ${n}`, email: `p${n}@example.com`, phone: '' });
  render(<MailPreview mail={defaultTexts.sent} kind="sent" paper={paper} values={values} signature={defaultSignature} from={{ name: 'Test Owner', email: 'billing@example.com' }} people={{ to: [p(1)], cc: [1, 2, 3, 4, 5, 6].map(p), bcc: [] }} />);
  expect(screen.getByText('Test Owner (billing@example.com)')).toBeTruthy(); expect(screen.getByText('Person 1 (p1@example.com), Person 2 (p2@example.com), Person 3 (p3@example.com) and 3 more')).toBeTruthy(); expect(screen.queryByText('Bcc')).toBeNull();
  expect(screen.getByText('Invoice INVEXS2026008 from Test Owner')).toBeTruthy(); expect(screen.getByText('INVEXS2026008.pdf')).toBeTruthy(); expect(screen.getByTitle('The email').getAttribute('sandbox')).not.toContain('allow-scripts');
  fireEvent.click(screen.getByRole('button', { name: 'See it full size' })); expect(screen.getByTitle('Email on a phone')).toBeTruthy(); expect(screen.getByTitle('Email on a computer')).toBeTruthy();
});
