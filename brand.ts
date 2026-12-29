/** Your brand. Change this file and the pictures in public/brand to make the app yours. */
export const brand = {
  name: 'Ytosko',
  appName: 'Ytosko Invoice',
  website: 'https://ytosko.dev',
  /** Shown at the bottom of every invoice. */
  thanks: 'Thank you for your business.',
  logo: '/brand/logo.svg',
  /** The same logo as a PNG, because many email apps don't show SVG. Height in emails: 28 px. */
  logoPng: '/brand/logo.png',
  mark: '/brand/mark.svg',
  /** Starts every invoice number: INV + unit code + year + 001. */
  numberPrefix: 'INV',
  colors: { ink: '#0F172A', accent: '#0284C7' },
} as const;
