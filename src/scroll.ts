import { PixelRatio, Platform } from 'react-native';
import type { NativeScrollEvent, NativeSyntheticEvent } from 'react-native';
import type Carousel from './Carousel.js';
import { freezeWebScroll, isPendingWebRouteOffset } from './webScroll.js';

const MOMENTUM_START_GRACE = 48;

type ScrollEvent = NativeSyntheticEvent<NativeScrollEvent>;

/** Fresh native momentum that began at the canonical slot after a correction. */
export interface NativeMomentum {
  start: number;
  sample: number;
}

interface ScrollCommand {
  /** Target horizontal offset in DIP. */
  offset: number;
  /** Whether to animate to the target. */
  animated: boolean;
  /** Skip the Android retry for an instant jump. */
  nofix?: boolean;
  /** Stop a superseded browser animation before waiting for layout. */
  freeze?: boolean;
}

/** Pauses autoplay and invalidates deferred corrections from the previous scroll. */
export function _onScrollBegin(this: Carousel) {
  this.scrollVersion += 1;
  this._cancelLoopScroll();
  this.nativeMomentum = undefined;
  this.didBeginDrag = true;
  this.isDragHeld = true;
  this.animatedTarget = undefined;
  this.supersededAnimatedTarget = undefined;
  this.ignoreUnownedCompletion = false;
  this._clearReleaseSettle();
  this._clearTimer();
}

/** @param event - Native finger-release event. */
export function _onScrollEndDrag(this: Carousel, event: ScrollEvent) {
  if (!this.isDragHeld) return;
  this.isDragHeld = false;
  // A command issued while the finger was held owns the ensuing settle.
  if (this.loopScroll || this.animatedTarget !== undefined) {
    this._cancelReleasedDrag();
    this._setUpTimer();
    return;
  }
  if (!this._canScroll()) {
    this._cancelReleasedDrag();
    return;
  }
  const offset = event.nativeEvent.contentOffset?.x;
  if (offset === undefined || !Number.isFinite(offset)) return;

  // iOS can release without either momentum event. Let native paging take
  // over first: zero velocity alone does not mean there won't be a snap.
  this.releaseOffset = offset;
  this.releaseTimer = setTimeout(() => {
    const finalOffset = this.releaseOffset;
    this._clearReleaseSettle();
    // Native momentum from this drag may still end at a different offset.
    this.ignoreUnownedCompletion = true;
    if (finalOffset !== undefined) this._settleScroll(finalOffset);
  }, MOMENTUM_START_GRACE);
}

/** Cancels the release fallback and discards its last observed offset. */
export function _clearReleaseSettle(this: Carousel) {
  clearTimeout(this.releaseTimer);
  this.releaseOffset = undefined;
}

/** Lets native momentum settle the drag instead of the release fallback. */
export function _onMomentumBegin(this: Carousel, event: ScrollEvent) {
  if (!this.isDragHeld) this._clearReleaseSettle();
  this.nativeMomentum = undefined;
  if (
    this.didBeginDrag ||
    this.animatedTarget !== undefined ||
    this.loopScroll ||
    this.placementTimer !== undefined ||
    !this.ignoreUnownedCompletion ||
    !this._canScroll()
  )
    return;
  const start = event.nativeEvent.contentOffset?.x;
  // Momentum at the old slot is not evidence that the corrected strip moved.
  if (
    start !== undefined &&
    Math.abs(start - this._getCriticalOffset(this.state.currentPage)) <=
      1 / PixelRatio.get()
  ) {
    this.nativeMomentum = { start, sample: start };
  }
}

/** @returns Whether there is a slide and a usable measured width. */
export function _canScroll(this: Carousel) {
  const {
    childrenLength,
    size: { width }
  } = this.state;
  return childrenLength > 0 && Number.isFinite(width) && width > 0;
}

/**
 * Settles the logical page and rearms autoplay, ignoring redundant native
 * completions caused by internal jumps.
 * @param event - Native momentum-end event.
 */
export function _onScrollEnd(this: Carousel, event: ScrollEvent) {
  // Android can report cancellation of an older animation after drag begin.
  if (this.isDragHeld) return;
  // Offsets reported while placement is pending belong to the old geometry.
  if (this.placementTimer !== undefined && !this.didBeginDrag) return;

  const offset = event.nativeEvent.contentOffset?.x;
  if (!this._canScroll() || offset === undefined || !Number.isFinite(offset))
    return;

  this._settleScroll(offset);
}

/** Settles a drag or programmatic scroll using a validated offset. */
export function _settleScroll(
  this: Carousel,
  offset: number,
  skippedPage?: number
) {
  if (this.loopScroll?.pending) return;
  // Native scroll offsets are reported in DIP but can be rounded to pixels.
  const tolerance = 1 / PixelRatio.get();
  const isAlignedWith = (target: number | undefined) =>
    target !== undefined &&
    offset >= target - tolerance &&
    offset <= target + tolerance;
  const didBeginDrag = this.didBeginDrag;
  const hasAnimatedTarget = this.animatedTarget !== undefined;
  const momentum = this.nativeMomentum;
  const hasNativeProgress =
    momentum &&
    Math.abs(momentum.sample - momentum.start) > tolerance &&
    isAlignedWith(momentum.sample);
  // Native can report an older command's completion. After a canonical
  // replacement, reject the old target only if no sample backs it up.
  // Web instead settles the latest physical offset, including interruptions.
  if (
    Platform.OS !== 'web' &&
    !didBeginDrag &&
    (hasAnimatedTarget
      ? !isAlignedWith(this.animatedTarget)
      : !hasNativeProgress &&
        (this.ignoreUnownedCompletion ||
          (isAlignedWith(this.supersededAnimatedTarget) &&
            !isAlignedWith(this.visibleOffset))))
  ) {
    return;
  }

  // Only an accepted completion consumes the current momentum samples.
  this.nativeMomentum = undefined;
  this._clearReleaseSettle();
  this.visibleOffset = offset;
  let page = this._calculateCurrentPage(offset);
  const { currentPage } = this.state;
  // Only the isolated, clipped wheel packet can skip the starting copy.
  if (page === currentPage && skippedPage === page) page = 1 - page;
  const samePage = page === currentPage;
  const aligned = isAlignedWith(this._getCriticalOffset(page));
  // Native may emit a scroll-end event for an instant jump. Once aligned,
  // only a real drag or a pending animation needs to rearm autoplay.
  if (
    samePage &&
    aligned &&
    !didBeginDrag &&
    !hasAnimatedTarget &&
    !this.state.extraCopies
  ) {
    if (Platform.OS === 'web') this._setUpTimer();
    return;
  }

  this.didBeginDrag = false;
  this._cancelLoopScroll();
  if (hasAnimatedTarget) {
    // A canonical completion does not jump, and future native momentum
    // (e.g. keyboard or trackpad) need not start with a touch drag.
    this.ignoreUnownedCompletion =
      !aligned && Boolean(this._hasLoopClones(this.state.childrenLength));
  } else {
    this.supersededAnimatedTarget = undefined;
  }
  this.animatedTarget = undefined;
  const scrollVersion = ++this.scrollVersion;
  const finishScroll = () => {
    // React can commit the page change after a newer drag or scroll command.
    if (scrollVersion !== this.scrollVersion) return;
    if (aligned) this._removeExtraCopies();
    else this._placeCritical(page);
    this._setUpTimer();
  };
  if (samePage) {
    finishScroll();
    if (didBeginDrag) this._notifyPageChange(page);
  } else {
    this._setCurrentPage(page, finishScroll);
  }
}

/**
 * Reports a new predicted destination without committing the page selection.
 * @param event - Native scroll event.
 */
export function _onScroll(this: Carousel, event: ScrollEvent) {
  let currentOffset = event.nativeEvent.contentOffset?.x;
  if (
    !this._canScroll() ||
    currentOffset === undefined ||
    !Number.isFinite(currentOffset)
  )
    return;
  if (this.loopScroll?.pending) {
    if (Platform.OS !== 'web') return;
    // A queued sample can still describe the superseded animation rather
    // than the frozen strip. Check the live DOM before giving up the route.
    currentOffset = this._getVisibleOffset(currentOffset);
    if (isPendingWebRouteOffset(this, this.loopScroll, currentOffset)) return;
    this._interruptPendingWebRoute(currentOffset);
  }
  this.visibleOffset = currentOffset;
  if (this.nativeMomentum) this.nativeMomentum.sample = currentOffset;

  if (this.releaseOffset !== undefined) this.releaseOffset = currentOffset;
  const node = this._getWebLoopNode();
  const previousOffset =
    (node ? this.webPlacedOffset : undefined) ?? this.offset;
  this.webPlacedOffset = undefined;
  if (
    currentOffset === this.offset &&
    currentOffset === previousOffset &&
    (node ||
      (this.animatedTarget !== undefined &&
        this._hasLoopClones(this.state.childrenLength)))
  )
    return;

  const direction = currentOffset > this.offset ? 'right' : 'left';
  this.offset = currentOffset;
  const nextPage = this._calculateNextPage(direction);
  if (
    Platform.OS === 'web' &&
    this.placementTimer === undefined &&
    currentOffset !== previousOffset
  ) {
    this._trackWebScroll(
      currentOffset,
      Math.sign(currentOffset - previousOffset),
      node
    );
  }
  if (this.nextPage !== nextPage) {
    this.nextPage = nextPage;
    this.props.onPageBeingChanged?.(nextPage);
  }
}

/** Discards a released drag that no longer owns the selection. */
export function _cancelReleasedDrag(this: Carousel) {
  this._clearReleaseSettle();
  if (!this.didBeginDrag || this.isDragHeld) return false;
  this.didBeginDrag = false;
  this.ignoreUnownedCompletion = true;
  return true;
}

/**
 * Sends a native scroll command and records its target if it animates.
 * @param options - Horizontal scroll command.
 */
export function _scrollTo(this: Carousel, options: ScrollCommand) {
  const { offset, animated, nofix, freeze } = options;
  if (this.scrollView && this._canScroll()) {
    this._clearWebScroll();
    this.scrollVersion += 1;
    if (this.animatedTarget !== undefined)
      this.supersededAnimatedTarget = this.animatedTarget;
    if (
      this.animatedTarget !== undefined ||
      (!animated && (nofix || this.reduceMotion !== false))
    ) {
      this.ignoreUnownedCompletion = true;
    }
    this.animatedTarget = animated ? offset : undefined;
    this.nativeMomentum = undefined;
    if (!freeze || !freezeWebScroll(this, offset)) {
      this.scrollView.scrollTo({ y: 0, x: offset, animated });
    }
    // Do not mistake this instant command for user motion if wheel arrives
    // before its scroll event. Prediction still sees that event normally.
    if (!animated) {
      this.webPlacedOffset = this._getWebLoopNode()?.scrollLeft;
      this.visibleOffset =
        this.webPlacedOffset ?? this._getVisibleOffset(offset);
    }

    // Keep Android's paging-stall workaround (#50) for standalone jumps
    // only when motion is allowed and the jump is not followed by animation.
    if (
      !nofix &&
      this.reduceMotion === false &&
      Platform.OS === 'android' &&
      !animated
    ) {
      this.scrollView.scrollTo({ y: 0, x: offset, animated: true });
    }
  }
}
