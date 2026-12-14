import { callFn } from '@/api/supabaseClient';

/** fn clinic: clinic sign-ups (O-line clinic, 12/14/2026). Kept apart from plans, packs and class credit. */
export const clinicFn = (body) => callFn('clinic', { body });
export const money = (c) => `$${(c / 100).toFixed(c % 100 ? 2 : 0)}`;
