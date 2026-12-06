import React from 'react';
import type { ReactNode } from 'react';
import { Text, View } from 'react-native';
import type { ViewportSize } from './Carousel.js';
import { getLoopCopyCount } from './geometry.js';
import type { CarouselProps } from './types.js';

/** Builds fixed-width page slots, including loop copies or an empty placeholder. */
export function renderPages(
  size: ViewportSize,
  propsChildren: CarouselProps['children'],
  pageStyle: CarouselProps['pageStyle'],
  isLooped: boolean | undefined,
  extraCopies: number
) {
  const children = React.Children.toArray(propsChildren);
  const slot = (
    page: ReactNode,
    index: number,
    namespace: 'original' | 'copy' | 'placeholder'
  ) => {
    // toArray normalizes keys (including nested child paths). Keep originals
    // and their independent loop copies in separate reconciliation namespaces.
    const identity =
      React.isValidElement(page) && page.key != null
        ? `key:${page.key}`
        : `position:${index}`;
    // Fix the slot size so pageStyle cannot change the paging stride.
    return (
      <View style={size} key={`${namespace}:${identity}`}>
        <View style={[size, pageStyle]}>{page}</View>
      </View>
    );
  };

  if (!children.length) {
    return [
      slot(
        <View>
          <Text>You are supposed to add children inside Carousel</Text>
        </View>,
        0,
        'placeholder'
      )
    ];
  }

  const pages = children.map((page, i) => slot(page, i, 'original'));
  // A strip like [0, 1, 2, 0, 1] gives the trailing copy of page 0 a
  // neighbor in both directions.
  const copyCount = getLoopCopyCount(children.length, isLooped, extraCopies);
  for (let i = 0; i < copyCount; i += 1) {
    pages.push(slot(children[i], i, 'copy'));
  }
  return pages;
}
