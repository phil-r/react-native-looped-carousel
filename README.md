# Looped carousel for React Native
[![NPM version](https://img.shields.io/npm/v/react-native-looped-carousel.svg)](https://www.npmjs.com/package/react-native-looped-carousel)
[![CI](https://github.com/phil-r/react-native-looped-carousel/actions/workflows/ci.yml/badge.svg)](https://github.com/phil-r/react-native-looped-carousel/actions/workflows/ci.yml)

A looping carousel built on React Native's `ScrollView` for iOS and Android. The carousel wraps between the first and last slides when scrolling settles; it does not scroll continuously past the ends of the native scroll view.

Based on [react-native framework](https://github.com/facebook/react-native/) by Facebook.

## Demo

Try the carousel in these Expo SDK 58 Snacks:

- [Simple](https://snack.expo.dev/@phil/carousel-simple-example): autoplay and swipe wrapping.
- [Modal](https://snack.expo.dev/@phil/carousel-modal-example): open a carousel in a modal.
- [Arrows](https://snack.expo.dev/@phil/carousel-arrow-example): arrow navigation without looping.
- [Dynamic content](https://snack.expo.dev/@phil/carousel-dynamic-content-example): add and remove slides.
- [Animate to page](https://snack.expo.dev/@phil/carousel-animate-to-page-example): jump to a slide with `animateToPage()`.

You can also [run the example locally](#run-the-expo-go-example).

![demo gif](https://user-images.githubusercontent.com/577316/37863420-40c62c8c-2f5e-11e8-8eb4-23b8e7ea499e.gif)

## Install in a plain React Native app

To try the beta in a modern React Native app:

```sh
npm install react-native-looped-carousel@0.2.0-beta.2
```

Installing without a version still gives you the stable release (`0.1.13`).

To try this checkout in an existing React Native app, run `bun pm pack` from the repository root, then install the tarball from your app directory using your app's package manager:

```sh
npm install /absolute/path/to/react-native-looped-carousel-0.2.0-beta.2.tgz
```

The beta requires React `^18.2.0 || ^19.0.0` and React Native `>=0.76 <1` as peer dependencies. It was verified with React 19.3.0 and React Native 0.88.1. The `beta.1` fix for autoplay stalling on React Native Web was verified in Chromium. `beta.2` addresses a separate two-slide loop issue on web: if a swipe or trackpad fling overshoots the neighboring slide and reaches the outer copy of the starting slide, the carousel settles on the skipped slide instead of snapping back.

Use the import shown in [Usage](#usage). After changing the library, pack and reinstall it, then restart Metro.

## Run the Expo Go example

Use Bun 1.4.5, Node.js 24 (24.3.0 or later for Expo CLI), and Expo Go for SDK 58. From the repository root:

```sh
cd example
bun install --frozen-lockfile
bun run start
```

Scan the QR code with Expo Go. The example installs a copy of this checkout (`file:..`), not the registry release. No root install is needed. See [the example README](example/README.md) for what to try and how to pick up library edits.

Verified with Expo SDK 58 (Expo 58.1.1), React Native 0.88.1, and React 19.3.0. The example bundled and rendered in Expo Go on the iOS simulator and Android emulator. Swiping across the loop boundary worked in both directions on Android. The package also bundled in a plain React Native 0.88.1 app.

## Development

Use Bun 1.4.5 and Node.js 24. From the repository root:

```sh
bun install --frozen-lockfile
bun run lint
bun run format:check
bun run test
```

`bun run format` applies the formatting rules. `bun run test` runs Bun’s test runner with `--isolate` so the React Native host stub stays in its test file. You can also run `bun test` directly.

## Props

Name | propType | default value | description
--- | --- | --- | ---
autoplay | boolean | true | enables auto animations
delay | number | 4000 | number in milliseconds between auto animations
currentPage | number | 0 | zero-based initial page; changing this prop after mount does not navigate
pageStyle | style | null | style for pages
contentContainerStyle | style | null | `contentContainerStyle` for the scrollView
onAnimateNextPage | func | null | callback that is called with 0-based Id of the current page
onPageBeingChanged | func | null | callback that is called when scroll start with 0-based Id of the next page
swipe | bool | true | motion control for Swipe
keyboardShouldPersistTaps | [`ScrollView` option](https://reactnative.dev/docs/scrollview#keyboardshouldpersisttaps) | React Native default (`'never'`) | controls whether taps dismiss the keyboard when it is open
isLooped | bool | true | wraps between the first and last slides
**Pagination** | --- | --- | ---
pageInfo | boolean | false | shows `{currentPage} / {totalNumberOfPages}` pill at the bottom
pageInfoBackgroundColor | string | 'rgba(0, 0, 0, 0.25)' | background color for pageInfo
pageInfoBottomContainerStyle | style | null | style for the pageInfo container
pageInfoTextStyle | style | null | style for text in pageInfo
pageInfoTextSeparator | string | ' / ' | separator for `{currentPage}` and `{totalNumberOfPages}`
**Bullets** | --- | --- | ---
bullets | bool | false | wether to show "bullets" at the bottom of the carousel
bulletStyle | style | null | style for each bullet
bulletsContainerStyle | style | null | style for the bullets container
chosenBulletStyle | style | null | style for the selected bullet
getBulletAccessibilityLabel | function | `Go to slide X of Y` | returns a screen reader label for a bullet; receives `(index, pageCount)` with a zero-based index
**Arrows** | --- | --- | ---
arrows | bool | false | wether to show navigation arrows for the carousel
arrowStyle | style | null | style for navigation arrows
leftArrowStyle | style | null | style for left navigation arrow
rightArrowStyle | style | null | style for right navigation arrow
arrowsContainerStyle | style | null | style for the navigation arrows container
leftArrowText | string | 'Left' | label for left navigation arrow
rightArrowText | string | 'Right' | label for right navigation arrow
leftArrowAccessibilityLabel | string | 'Previous slide' | screen reader label for the left arrow, independent of its visible text
rightArrowAccessibilityLabel | string | 'Next slide' | screen reader label for the right arrow, independent of its visible text

Bullets and arrows default to 48 × 48 minimum touch targets; bullet styles apply to the visual dots. Leave room for those targets when customizing control styles. The selected bullet does not navigate. Arrows are disabled when there are fewer than two slides, or in the blocked direction at either end when `isLooped={false}`.

When the system’s Reduce Motion setting is enabled, autoplay pauses and arrow, bullet, and `animateToPage(index)` navigation jumps directly to the selected slide. Swiping remains available.

Use stable, unique React keys for slides you reorder. Their original instances retain local state, but the selected page stays at the same logical index. Loop copies are separate instances and don't share local state with the originals. To share state between an original and its copy, keep it outside the slide and pass it in, or disable looping if you only need one instance.

## Methods

Attach a ref to `<Carousel>` to access its methods. Use `animateToPage(index)` to change pages after mount.

Name | argument | description
--- | --- | ---
**Get** | --- | ---
`getCurrentPage()` | --- | returns the zero-based logical index of the current slide, not its position in the looped scroll view
**Animate** | --- | ---
`animateToPage(index)` | index (number) | go to the slide at the given zero-based index
`_animateNextPage()` | --- | go to the next page
`_animatePreviousPage()` | --- | go to the previous page

### Programmatic navigation

```js
import React, { useRef } from 'react';
import { Button, Text, View, useWindowDimensions } from 'react-native';
import Carousel from 'react-native-looped-carousel';

export default function CarouselWithRef() {
  const carousel = useRef(null);
  const { width } = useWindowDimensions();
  const size = { width, height: 180 };
  const goToSecondSlide = () => carousel.current?.animateToPage(1);

  return (
    <View>
      <Carousel ref={carousel} style={size} autoplay={false}>
        <View style={[size, { backgroundColor: '#BADA55' }]}><Text>First slide</Text></View>
        <View style={[size, { backgroundColor: '#ADD8E6' }]}><Text>Second slide</Text></View>
      </Carousel>
      <Button title="Go to second slide" onPress={goToSecondSlide} />
    </View>
  );
}
```

## Usage

```js
import React, { Component } from 'react';
import {
  Text,
  View,
  Dimensions,
} from 'react-native';
import Carousel from 'react-native-looped-carousel';

const { width, height } = Dimensions.get('window');

export default class CarouselExample extends Component {

  constructor(props) {
    super(props);

    this.state = {
      size: { width, height },
    };
  }

  _onLayoutDidChange = (e) => {
    const layout = e.nativeEvent.layout;
    this.setState({ size: { width: layout.width, height: layout.height } });
  }

  render() {
    return (
      <View style={{ flex: 1 }} onLayout={this._onLayoutDidChange}>
        <Carousel
          delay={2000}
          style={this.state.size}
          autoplay
          pageInfo
          onAnimateNextPage={(p) => console.log(p)}
        >
          <View style={[{ backgroundColor: '#BADA55' }, this.state.size]}><Text>1</Text></View>
          <View style={[{ backgroundColor: 'red' }, this.state.size]}><Text>2</Text></View>
          <View style={[{ backgroundColor: 'blue' }, this.state.size]}><Text>3</Text></View>
        </Carousel>
      </View>
    );
  }
}
```

## Used in
 - [React Native Buyscreen](https://github.com/appintheair/react-native-buyscreen)

## See also
 - [React Native Grid Component](https://github.com/phil-r/react-native-grid-component)

----

More on react-native here: https://facebook.github.io/react-native/docs/getting-started.html
