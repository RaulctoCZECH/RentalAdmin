import { useLayoutEffect, useRef, useState } from 'react';
import { useLocation, useNavigationType } from 'react-router-dom';

export function useListSearchDraft(query: string, commit: (value: string) => void) {
  const { pathname, key } = useLocation();
  const navigationType = useNavigationType();
  const historyKey = navigationType === 'REPLACE' ? null : key;
  const [draft, setDraft] = useState(query);
  const timer = useRef<number | undefined>(undefined);
  const submitted = useRef<string | null>(null);
  const commitRef = useRef(commit);

  useLayoutEffect(() => { commitRef.current = commit; });
  useLayoutEffect(() => () => window.clearTimeout(timer.current), [pathname]);

  const lastLocation = useRef({ pathname, historyKey, query });
  useLayoutEffect(() => {
    const changedRoute = lastLocation.current.pathname !== pathname
      || (historyKey !== null && lastLocation.current.historyKey !== historyKey);
    const changedQuery = lastLocation.current.query !== query;
    lastLocation.current = { pathname, historyKey, query };
    if (!changedRoute && submitted.current === query) {
      submitted.current = null;
      return;
    }
    // A replacement for another filter can change the navigation type without changing q.
    if (!changedRoute && !changedQuery) return;
    window.clearTimeout(timer.current);
    timer.current = undefined;
    submitted.current = null;
    setDraft(query);
  }, [query, pathname, historyKey]);

  function change(value: string) {
    setDraft(value);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => {
      timer.current = undefined;
      submitted.current = value;
      commitRef.current(value);
    }, value ? 180 : 0);
  }

  function reset() {
    window.clearTimeout(timer.current);
    timer.current = undefined;
    submitted.current = null;
    setDraft('');
  }

  return { draft, change, reset };
}
