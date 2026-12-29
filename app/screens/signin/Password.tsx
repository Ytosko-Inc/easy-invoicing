import { useState } from 'react';
import './signin.css';

/** A password box that password managers understand, with a button to see what was typed. */
export function Password({ label, value, onChange, fresh, className = '' }: { label: string; value: string; onChange: (v: string) => void; /** A new password, not the saved one. */ fresh?: boolean; className?: string }) {
  const [seen, setSeen] = useState(false);
  return <div className={`pw ${className}`}>
    <label>{label}<input type={seen ? 'text' : 'password'} name={fresh ? 'new-password' : 'password'} autoComplete={fresh ? 'new-password' : 'current-password'} autoCapitalize="none" spellCheck={false} required value={value} onChange={(e) => onChange(e.target.value)} /></label>
    <button type="button" aria-label={`${seen ? 'Hide' : 'Show'} the password`} onClick={() => setSeen(!seen)}>{seen ? 'Hide' : 'Show'}</button>
  </div>;
}
