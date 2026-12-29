/** Also used inside Postgres, for big imports. */
export const emailPattern = '^[^\\s@,<>"]+@[^\\s@,<>"]+\\.[^\\s@,<>"]+$';
const re = new RegExp(emailPattern);
export const isEmail = (x: string) => x.length < 255 && re.test(x);
