import { useCallback, useState } from 'react';

import { useDebounce } from '@onekeyhq/kit/src/hooks/useDebounce';

export function useSwapTokenSearchKeyword(delay = 500) {
  const [searchIntent, setSearchIntent] = useState({
    keyword: '',
    revision: 0,
  });
  const debouncedIntent = useDebounce(searchIntent, delay);
  const setSearchKeyword = useCallback((text: string) => {
    const keyword = text.trim();
    setSearchIntent((previous) =>
      previous.keyword === keyword
        ? previous
        : { keyword, revision: previous.revision + 1 },
    );
  }, []);
  // A new round can have the same text as an earlier completed search. Debounce
  // the round as well so clearing and retyping cannot reuse the old timer value.
  return {
    searchKeyword: searchIntent.keyword,
    setSearchKeyword,
    requestedSearchKeyword: searchIntent.keyword ? debouncedIntent.keyword : '',
    searchRound: searchIntent.revision,
    isSearchKeywordSettling:
      Boolean(searchIntent.keyword) &&
      searchIntent.revision !== debouncedIntent.revision,
  };
}

// The active network stays selected behind Favorites. Its request must never
// receive text typed into the local watchlist filter.
export function useSwapTokenSelectorSearch(desktop: boolean, delay?: number) {
  const [input, setInput] = useState('');
  const {
    searchKeyword,
    setSearchKeyword,
    requestedSearchKeyword,
    searchRound,
    isSearchKeywordSettling,
  } = useSwapTokenSearchKeyword(delay);
  const [entryKeyword, setEntryKeyword] = useState<string>();
  const showingFavorites = desktop && entryKeyword !== undefined;
  const leaveFavorites = useCallback(() => setEntryKeyword(undefined), []);
  const onChangeText = useCallback(
    (text: string) => {
      setInput(text);
      setSearchKeyword(text);
    },
    [setSearchKeyword],
  );
  return {
    input,
    setInput,
    onChangeText,
    searchKeyword,
    setSearchKeyword,
    searchRound,
    rowSearchKeyword: showingFavorites ? searchKeyword : requestedSearchKeyword,
    requestedSearchKeyword: showingFavorites ? '' : requestedSearchKeyword,
    isSearchKeywordSettling: !showingFavorites && isSearchKeywordSettling,
    showingFavorites,
    leaveFavorites,
    favorites: {
      selected: showingFavorites,
      onSelect: () => setEntryKeyword(searchKeyword),
      // Typing in an empty watchlist searches the available networks. Keep
      // a query brought in from the previous list on the suggestions page.
      searchEmpty: Boolean(
        requestedSearchKeyword &&
        requestedSearchKeyword !== entryKeyword &&
        !isSearchKeywordSettling,
      ),
    },
  };
}
