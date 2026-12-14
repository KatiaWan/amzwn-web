import { mountAdsWorkbench } from './workbench.mjs';

const getSession = () => window.AMZWN?.currentSession?.() ?? Promise.resolve(null);
const refreshSession = async () => {
  if (typeof window.AMZWN?.refreshSession === 'function') {
    return window.AMZWN.refreshSession();
  }
  const auth = window.AMZWN?.client?.auth ?? window.AMZWN?.supabase?.auth;
  if (typeof auth?.refreshSession === 'function') {
    const res = await auth.refreshSession();
    return res?.data?.session ?? null;
  }
  return null;
};
const redirectToLogin = () => {
  if (typeof window !== 'undefined' && window.location) {
    window.location.replace('../');
  }
};

const initialSession = await getSession().catch(() => null);
if (!initialSession?.access_token) {
  redirectToLogin();
} else {
  mountAdsWorkbench(document.getElementById('ads-workbench'), {
    apiOrigin: 'https://api.amzwn.com',
    getSession,
    refreshSession,
    onUnauthenticated: redirectToLogin,
  });
}
