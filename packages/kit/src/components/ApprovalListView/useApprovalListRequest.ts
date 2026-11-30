import { useLayoutEffect, useRef } from 'react';

export function useApprovalListRequest(scope: string) {
  const request = useRef(0);
  useLayoutEffect(
    () => () => {
      request.current += 1;
    },
    [scope],
  );
  return request;
}
