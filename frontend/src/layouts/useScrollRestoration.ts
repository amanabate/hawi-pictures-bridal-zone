import { useEffect } from 'react';
import { useLocation } from 'react-router';

/** Scrolls to the top on navigation, or to the #anchor when the URL has one. */
export function useScrollOnNavigate(): void {
  const { pathname, hash } = useLocation();

  useEffect(() => {
    if (!hash) {
      window.scrollTo(0, 0);
      return;
    }
    // The target section may render after the route change; retry briefly.
    let attempts = 0;
    const timer = setInterval(() => {
      const el = document.getElementById(decodeURIComponent(hash.slice(1)));
      if (el || ++attempts > 20) {
        clearInterval(timer);
        el?.scrollIntoView({ behavior: 'smooth' });
      }
    }, 50);
    return () => clearInterval(timer);
  }, [pathname, hash]);
}
