import useIsBrowser from '@docusaurus/useIsBrowser';
import React, {ReactNode, useContext, useEffect, useState} from 'react';
import type {JSONOutput} from 'typedoc';

export interface Filters {
  private: boolean;
  inherited: boolean;
}

type FiltersContext = [Filters, (value: Filters) => void];

const FILTERS_KEY = 'api-filters';

/**
 * The filters used when the reader hasn't picked any. The server renders the
 * pages with these, since it can't read the reader's stored choice.
 */
export const DEFAULT_FILTERS: Filters = {
  inherited: true,
  private: false,
};

const Context = React.createContext<FiltersContext>([
  DEFAULT_FILTERS,
  () => {
    // do nothing
  },
]);

export function FiltersProvider({children}: {children: ReactNode}) {
  // The first render uses the defaults, like the server did, so hydration
  // matches its HTML. The reader's stored choice is applied right after, to
  // the member list and the TOC at once.
  const [filters, setFilters] = useState<Filters>(DEFAULT_FILTERS);
  const isBrowser = useIsBrowser();
  useEffect(() => {
    const stored = localStorage.getItem(FILTERS_KEY);
    if (stored) {
      setFilters(JSON.parse(stored));
    }
  }, []);

  return (
    <Context.Provider
      value={[
        filters,
        value => {
          if (isBrowser) {
            localStorage.setItem(FILTERS_KEY, JSON.stringify(value));
          }
          setFilters(value);
        },
      ]}
    >
      {children}
    </Context.Provider>
  );
}

export function useFilters(): FiltersContext {
  return useContext(Context);
}

export function matchFilters(
  filter: Filters,
  reflection: JSONOutput.DeclarationReflection,
) {
  const isPrivate =
    reflection.flags?.isPrivate || reflection.flags?.isProtected;
  if (!filter.private && isPrivate) return false;

  const isInherited = !!reflection.inheritedFrom;
  if (!filter.inherited && isInherited) return false;

  return true;
}
