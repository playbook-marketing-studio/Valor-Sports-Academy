import { callFn } from '@/api/supabaseClient';

/** fn clinic: clinic sign-ups (O-line clinic, 12/14/2026). Kept apart from plans, packs and class credit. */
export const clinicFn = (body) => callFn('clinic', { body });
export const money = (c) => `$${(c / 100).toFixed(c % 100 ? 2 : 0)}`;

// A parent on file who connects by email lands on /connect: offer the way back to the clinic day they picked.
const RETURN_KEY = 'vtp-clinic-return';
export const rememberClinic = (path) => { try { localStorage.setItem(RETURN_KEY, path); } catch { /* private mode */ } };
export const clinicReturn = () => { try { return localStorage.getItem(RETURN_KEY) || ''; } catch { return ''; } };
export const forgetClinic = () => { try { localStorage.removeItem(RETURN_KEY); } catch { /* private mode */ } };

/**
 * Landing copy per clinic key (Omar 12/14/2026: "add sebastians photo on that page and a bit of copywriting that sells").
 * Only the day list (the page the Instagram auto-DM opens) uses it; the sign-up steps keep the plain title.
 * The "N spots per day" line shows only when the day has a cap set in settings.clinics, so the page never
 * promises a limit the sign-up doesn't enforce.
 */
export const CLINIC_PAGES = {
  oline: {
    photo: '/images/clinic/coach-sebastian.webp',
    photoAlt: 'Coach Sebastian',
    headline: 'Train with a former NFL lineman',
    sub: 'One-time O-line clinic with Coach Sebastian. One hour. $30.',
    body: "Coach Sebastian went from the Pasco Bulldogs to Minot State to the NFL. Now he's back home, and for one hour he's coaching your athlete on the same stance, footwork and hands he learned at the highest level.",
    points: ['Small group, real reps', "Coached by someone who's played on Sundays", 'Built for linemen, K through college'],
    oneTime: "Don't miss out.",
    cta: 'Save a spot',
    // the card on the app's Home (12/23/2026): current families sign up from inside the app
    banner: { kicker: 'Winter break clinic', title: 'O-line clinic with Coach Sebastian', cta: 'Save a spot' },
  },
};
