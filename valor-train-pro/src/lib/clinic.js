import { callFn } from '@/api/supabaseClient';

/** fn clinic: clinic sign-ups (O-line clinic, 12/14/2026). Kept apart from plans, packs and class credit. */
export const clinicFn = (body) => callFn('clinic', { body });
export const money = (c) => `$${(c / 100).toFixed(c % 100 ? 2 : 0)}`;

// A parent on file who connects by email lands on /connect: offer the way back to the clinic day they picked.
const RETURN_KEY = 'vtp-clinic-return';
export const rememberClinic = (path) => { try { localStorage.setItem(RETURN_KEY, path); } catch { /* private mode */ } };
export const clinicReturn = () => { try { return localStorage.getItem(RETURN_KEY) || ''; } catch { return ''; } };
export const forgetClinic = () => { try { localStorage.removeItem(RETURN_KEY); } catch { /* private mode */ } };
