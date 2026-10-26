/**
 * The copy of the site for another computer (tools/make_portable.sh builds it with VITE_PORTABLE=1): every book is
 * built in for everyone (lib/builtinBooks.ts) and guests get the time controller too (their time is kept in the
 * browser, lib/guestTime.ts, and moves to the account when they sign up). The normal site: both off.
 */
export const PORTABLE = import.meta.env.VITE_PORTABLE === '1';
