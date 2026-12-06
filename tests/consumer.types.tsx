import React, { useRef } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Carousel, {
  type CarouselProps,
  type CarouselRef
} from 'react-native-looped-carousel';

const styles = StyleSheet.create({
  carousel: { width: 320, height: 180 },
  page: { backgroundColor: 'pink' },
  label: { fontWeight: 'bold' }
});

const props: CarouselProps = {
  style: [styles.carousel, false, null],
  pageStyle: styles.page,
  pageInfoTextStyle: styles.label,
  leftArrowText: <Text>Back</Text>,
  keyboardShouldPersistTaps: 'handled',
  onPageBeingChanged: null,
  getBulletAccessibilityLabel: (index, count) =>
    count > 1 ? `${index.toFixed()} of ${count.toFixed()}` : undefined
};

export function CarouselWithRef() {
  const carousel = useRef<CarouselRef>(null);

  function navigate() {
    const instance = carousel.current;
    if (!instance) return;
    const page: number = instance.getCurrentPage();
    instance.animateToPage(page);
    instance._animateNextPage();
    instance._animatePreviousPage();
    // @ts-expect-error Page indices are numbers.
    instance.animateToPage('0');
  }

  return (
    <Carousel
      {...props}
      ref={carousel}
      onAnimateNextPage={index => index.toFixed()}
    >
      <View />
      <Text onPress={navigate}>Go to slide</Text>
      {null}
    </Carousel>
  );
}
