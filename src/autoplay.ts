import { AccessibilityInfo } from 'react-native';
import type Carousel from './Carousel.js';

/** Reads and subscribes to Reduce Motion, preferring live updates over the initial read. */
export function observeReduceMotion(this: Carousel) {
  // Avoid animation until we know the platform preference.
  this.reduceMotion = undefined;
  let active = true;
  let receivedChange = false;
  const subscription = AccessibilityInfo.addEventListener(
    'reduceMotionChanged',
    enabled => {
      if (!active) return;
      receivedChange = true;
      updateReduceMotion.call(this, enabled);
    }
  );
  this.stopObservingReduceMotion = () => {
    active = false;
    subscription.remove();
  };
  const applyInitialPreference = (enabled: boolean) => {
    if (active && !receivedChange) updateReduceMotion.call(this, enabled);
  };
  AccessibilityInfo.isReduceMotionEnabled().then(applyInitialPreference, () =>
    applyInitialPreference(false)
  );
}

/** Applies a native Reduce Motion preference to autoplay and in-flight navigation. */
function updateReduceMotion(this: Carousel, enabled: boolean) {
  if (this.reduceMotion === enabled) return;
  this.reduceMotion = enabled;
  if (enabled) {
    this._clearTimer();
    // Finish any commanded animation at its canonical target. If layout
    // changed, the pending placement will use the new geometry instead.
    if (
      (this.animatedTarget !== undefined || this.loopScroll) &&
      this.placementTimer === undefined
    ) {
      if (this.loopScroll) this._placeCritical(this.loopScroll.page);
      else if (this.animatedTarget !== undefined)
        this._scrollTo({ offset: this.animatedTarget, animated: false });
    }
  } else {
    this._setUpTimer();
  }
}

/** Cancels the pending autoplay tick without changing scroll state. */
export function _clearTimer(this: Carousel) {
  clearTimeout(this.timer);
}

/** Starts a fresh autoplay delay when motion is allowed and no drag is in progress. */
export function _setUpTimer(this: Carousel) {
  if (
    this.reduceMotion === false &&
    !this.didBeginDrag &&
    !this.loopScroll &&
    !this.isWebTouching &&
    this.webScrollOffset === undefined &&
    this.props.autoplay &&
    this.state.childrenLength > 1
  ) {
    this._clearTimer();
    this.timer = setTimeout(this._animateNextPage, this.props.delay);
  }
}
