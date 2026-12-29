import { useEffect } from 'react';
import { brand } from '../brand';

/** The browser tab's name: "Organizations - Ytosko Invoice". */
export function useTitle(t: string | null | undefined) { useEffect(() => { if (t) document.title = `${t} - ${brand.appName}`; }, [t]); }
