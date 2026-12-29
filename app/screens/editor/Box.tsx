import { useRef, useState, type InputHTMLAttributes } from 'react';
import { toast } from '../../ui/ui';

/**
 * A box for a number. While typing it shows exactly what was typed; `onChange` gets it as soon as it can be read. When leaving
 * the box it is written nicely. Something that can't be read is never guessed: the old value comes back, with a message.
 */
export function Box<T extends string | number>({ value, read, show, onChange, example, ...rest }: { value: T; read: (t: string) => T | null; show: (v: T) => string; onChange: (v: T) => void; example: string } & Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange'>) {
  const [text, setText] = useState<string | null>(null), before = useRef(value), bad = text !== null && read(text) === null;
  return <input {...rest} value={text ?? show(value)} autoComplete="off" aria-invalid={bad || undefined}
    onFocus={(e) => { before.current = value; e.target.select(); }}
    onChange={(e) => { setText(e.target.value); const v = read(e.target.value); if (v !== null) onChange(v); }}
    onKeyDown={(e) => { rest.onKeyDown?.(e); if (e.defaultPrevented) setText(null); }}
    onBlur={() => { if (bad) { if (text!.trim()) toast(`"${text!.trim()}" is not clear. Write it like ${example}.`); onChange(before.current); } setText(null); }} />;
}
