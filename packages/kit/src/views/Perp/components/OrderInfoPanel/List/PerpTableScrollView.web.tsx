import { forwardRef, useImperativeHandle, useRef } from 'react';

import type { IScrollViewProps, IScrollViewRef } from '@onekeyhq/components';
import { ScrollView } from '@onekeyhq/components';

import { PerpOverlayScrollbar } from '../../PerpOverlayScrollbar';

export const PerpTableScrollView = forwardRef<IScrollViewRef, IScrollViewProps>(
  function PerpTableScrollView(props, forwardedRef) {
    const horizontal = props.horizontal === true;
    const scrollRef = useRef<IScrollViewRef>(null);
    useImperativeHandle(
      forwardedRef,
      () => scrollRef.current as IScrollViewRef,
    );
    return (
      <div
        style={{
          flex: 1,
          minWidth: 0,
          minHeight: 0,
          display: 'flex',
          position: 'relative',
        }}
      >
        <ScrollView
          {...props}
          ref={scrollRef}
          showsVerticalScrollIndicator={false}
          showsHorizontalScrollIndicator={false}
        />
        <PerpOverlayScrollbar scrollRef={scrollRef} horizontal={horizontal} />
      </div>
    );
  },
);
