# Changelog

## [0.2.0-beta.3]

### Fixed
- Two-slide loops on React Native Web now wrap during a swipe or horizontal trackpad scroll, rather than waiting for scrolling to settle. Edge detection accounts for fractional scroll positions near the browser's scroll limits.

## [0.2.0-beta.2]

### Fixed
- On React Native Web, a swipe or trackpad fling in a two-slide loop can overshoot the neighboring slide and reach the outer copy of the starting slide. The carousel now settles on the skipped slide and resumes autoplay if enabled, instead of snapping back to the starting slide.

## [0.2.0-beta.1]

### Fixed
- Fix autoplay stalling on React Native Web. The carousel now settles based on the last observed scroll position after scrolling goes quiet, rather than waiting for native drag or momentum events. Autoplay pauses during touch interaction and resumes after scrolling settles.

## [0.2.0-beta.0]

### Changed
- Update peer ranges to React `^18.2.0 || ^19.0.0` and React Native `>=0.76 <1`. Remove legacy PropTypes checks and the `prop-types` and `lodash.isequal` runtime dependencies.
- Give bullets and arrows accessible, customizable labels and 48 × 48 minimum touch targets. Bullets expose selection, and arrows expose disabled states at non-looping edges or with fewer than two slides.
- Honor the system Reduce Motion setting: pause autoplay and jump directly to the target on button or programmatic navigation without disabling swiping.

### Added
- Pass `keyboardShouldPersistTaps` through to the underlying `ScrollView`.

### Fixed
- Improve scroll settling and autoplay across loop boundaries, interrupted gestures or animations, layout changes, and slide-count changes.
- Preserve the original instances of keyed slides when reordering, and keep `pageStyle` from changing the paging stride.

## [0.1.13] - 2018-05-23
### Fixed
- `currentPage` not working when `isLooped` set to `false`

## [0.1.12] - 2018-05-22
### Added
- `Animate to page` example

### Changed
- Lots of small fixes

## [0.1.11] - 2018-05-19
### Added
- `onPageBeingChanged` event

## [0.1.6]
- Fix issue with carousel toScroll not working properly on Android
- Performance optimizations

## [0.1.3]
- Fixed issue with `currentPage` property not working properly

## [0.1.2]
- Fixed issue when single children wasn't displayed properly

## [0.1.1]
- Updated minimum `react-native` peerDependency to `0.25`

## [0.1.0]
- Major rewrite of the module
