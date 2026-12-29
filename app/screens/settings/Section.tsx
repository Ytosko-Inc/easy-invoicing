import type { ReactNode } from 'react';

/** One section: what it is on the left, its fields on the right. */
export const Section = ({ title, text, picture, children }: { title: string; text: string; picture?: ReactNode; children: ReactNode }) => <section className="set"><div>{picture}<h2>{title}</h2><p>{text}</p></div><div className="f">{children}</div></section>;
