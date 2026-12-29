import { brand } from '../brand';
import type { Business, Content, Profile, Sending, Settings, Signature } from './types';

export const defaultProfile: Profile = { name: '', picture: null, email: '' };
export const defaultBusiness: Business = { business: brand.name, name: '', street: '', street2: '', city: '', state: '', zip: '', country: '', reply: '', phone: '', tax: '' };
export const defaultSending: Sending = { zone: 'Asia/Dhaka', time: '10:00', domain: '', local: 'billing' };
export const defaultSignature: Signature = { name: '', line: brand.name.toUpperCase(), email: '', picture: '', phones: [], booking: { text: '', url: '' }, website: { text: brand.website.replace(/^https?:\/\//, 'www.'), url: brand.website }, icons: [] };
export const emptyContent = (senderName = '', local = 'billing', terms = 14): Content => ({ lines: [{ name: '', details: [''], qty: 1, price: 0 }], discount: null, tax: null, style: 'line', methodId: null, po: '', note: '', terms, issueDate: null, sender: { name: senderName, local } });
/** The name clients see in an email. Someone who only filled in the business details still has one. */
export const nameOf = (s: Pick<Settings, 'profile' | 'business'>) => s.profile.name || s.business.name || s.business.business;
