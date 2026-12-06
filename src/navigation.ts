import { PixelRatio, Platform } from 'react-native';
import type Carousel from './Carousel.js';
import { isPendingWebRouteOffset, recordWebFreeze } from './webScroll.js';
import type { WebFreeze } from './webScroll.js';

const LOOP_SCROLL_FALLBACK = 2000;

/** Relative navigation direction, as opposed to a shortest-path jump. */
export type StepDirection = -1 | 1;

/** A single navigation command, retained by identity until it settles or is cancelled. */
export interface LoopRoute {
  /** Logical destination. */
  readonly page: number;
  /** Physical offset the route was planned from. */
  readonly source: number;
  /** Physical start and end after translating to equivalent copies, in DIP. */
  readonly start: number;
  readonly end: number;
  /** Required width and number of temporary copies in the expanded strip. */
  readonly contentWidth: number;
  readonly neededCopies: number;
  /** Whether the route is waiting for its expanded strip to be measured. */
  pending: boolean;
  /** Whether to jump to the translated start before animating. */
  readonly rebase: boolean;
  /** A superseded browser animation may still deliver a compositor frame. */
  webFreeze?: WebFreeze;
}

/** Selects a logical destination and chooses direct placement or a scroll route. */
export function _navigateToPage(
  this: Carousel,
  page: number,
  direction?: StepDirection
) {
  const {
    currentPage,
    childrenLength,
    size: { width }
  } = this.state;
  if (!childrenLength) return;

  this._cancelReleasedDrag();
  const nextPage = this._normalizePageNumber(page);
  this._clearTimer();
  const hasLoop = this._hasLoopClones(childrenLength);
  const targetPage =
    this.loopScroll?.page ??
    (hasLoop && this.animatedTarget !== undefined
      ? this._calculateCurrentPage(this.animatedTarget)
      : currentPage);
  if (this.placementTimer !== undefined) {
    // Do not plan from an unplaced page or assume React's state has committed
    // by the time the placement timer runs.
    this.pendingPlacementPage = nextPage;
  } else if (nextPage !== targetPage) {
    if (this.reduceMotion !== false) {
      this._placeCritical(nextPage);
    } else if (this._canScroll() && hasLoop) {
      scrollLoopRoute.call(this, nextPage, direction);
    } else {
      this._scrollTo({ offset: nextPage * width, animated: true });
    }
  }
  // Keep the existing callback and timer behavior, even for the same page.
  this._setCurrentPage(nextPage);
  this._setUpTimer();
}

/**
 * Chooses the shortest or requested path across the strip. A route can shift
 * between equivalent copies and request more slots before animation can start.
 */
function planLoopRoute(
  this: Carousel,
  source: number,
  page: number,
  direction: StepDirection | undefined
): LoopRoute {
  const {
    childrenLength: count,
    extraCopies,
    size: { width }
  } = this.state;
  const startSlot = source / width;
  const wholeSlot = Math.floor(startSlot);
  let forward = wholeSlot + ((page - (wholeSlot % count) + count) % count);
  if (forward < startSlot) forward += count;
  const backward = forward === startSlot ? forward : forward - count;
  // Ref navigation breaks ties forward; arrows/autoplay supply a direction.
  const takeForward =
    direction === undefined
      ? forward - startSlot <= startSlot - backward
      : direction === 1;
  let end = takeForward ? forward : backward;

  // Fit the route on the strip by moving only between equivalent copies.
  // Native can keep the fractional progress of an interrupted command.
  let shift = 0;
  if (Math.min(startSlot, end) < 0) shift = count;
  else if (
    Math.min(startSlot, end) >= count &&
    ((startSlot === count && end > startSlot) ||
      Math.max(startSlot, end) > count + 1 + extraCopies)
  )
    shift = -count;
  end += shift;
  const start = source + shift * width;
  const neededCopies = Math.max(
    0,
    Math.ceil(Math.max(startSlot + shift, end)) - count - 1
  );
  const contentWidth =
    (count + 2 + Math.max(extraCopies, neededCopies)) * width;
  return {
    page,
    source,
    start,
    end: end * width,
    contentWidth,
    neededCopies,
    pending:
      neededCopies > 0 &&
      (neededCopies > extraCopies ||
        !hasMeasuredLoopRoute.call(this, contentWidth)),
    rebase: shift !== 0
  };
}

function scrollLoopRoute(
  this: Carousel,
  page: number,
  direction?: StepDirection
) {
  const {
    extraCopies,
    size: { width }
  } = this.state;
  const source = this._getVisibleOffset();
  const previousFreeze = this.loopScroll?.webFreeze;
  const replacedLoopScroll = this._cancelLoopScroll();
  let route = planLoopRoute.call(this, source, page, direction);
  const animatedTarget = this.animatedTarget;
  if (route.pending && animatedTarget !== undefined) {
    // RN Web uses mandatory CSS paging snaps. Freeze on a slot and fit the
    // route again without allowing that snap to reverse the chosen direction.
    const web = Platform.OS === 'web';
    const freeze = web ? Math.round(source / width) * width : source;
    this._scrollTo({
      offset: freeze,
      animated: false,
      nofix: true,
      freeze: web
    });
    if (web) {
      const chosenDirection = Math.sign(route.end - route.start);
      route = planLoopRoute.call(
        this,
        this.visibleOffset,
        page,
        chosenDirection === 0 ? direction : chosenDirection > 0 ? 1 : -1
      );
      if (route.pending)
        route.webFreeze = recordWebFreeze(source, animatedTarget, route.source);
    }
  }
  // Replacing a pending route doesn't stop the old compositor work again.
  if (route.pending) route.webFreeze ??= previousFreeze;
  if (
    route.neededCopies ||
    extraCopies ||
    replacedLoopScroll ||
    route.end !== this._getCriticalOffset(page)
  ) {
    this.loopScroll = route;
    armLoopScrollFallback.call(this, route);
  }
  if (route.pending) {
    // A command sent before content expands can be clipped at the old edge.
    this.scrollVersion += 1;
    this.ignoreUnownedCompletion = true;
    this._clearWebScroll();
    if (route.neededCopies > extraCopies)
      this.setState({ extraCopies: route.neededCopies });
  } else {
    startLoopRoute.call(this, route);
  }
}

function startLoopRoute(this: Carousel, route: LoopRoute, liveOffset?: number) {
  let start = liveOffset ?? route.start;
  if (route.rebase) {
    const { width } = this.state.size;
    const offset =
      Platform.OS === 'web'
        ? Math.round(route.start / width) * width
        : route.start;
    this._scrollTo({ offset, animated: false, nofix: true });
    start = this.visibleOffset;
  }
  // Native can coalesce the rebase echo with the first animation sample.
  // Compare that sample to the translated start, not the pre-jump offset.
  this.offset = start;
  if (Math.abs(start - route.end) <= 1 / PixelRatio.get()) {
    // There may be no event at all when a replacement is already visible.
    if (
      this.animatedTarget !== undefined ||
      route.end !== this._getCriticalOffset(route.page)
    ) {
      this._placeCritical(route.page);
    } else {
      this._removeExtraCopies(this._cancelLoopScroll());
    }
    this._setUpTimer();
    return;
  }
  this._scrollTo({ offset: route.end, animated: true });
}

function hasMeasuredLoopRoute(this: Carousel, width: number) {
  const tolerance = Math.min(1, this.state.size.width / 2);
  return (
    this.loopContentWidth !== undefined &&
    Math.abs(this.loopContentWidth - width) <= tolerance
  );
}

/** Records strip measurement; RN Web needs this listener from mount. */
export function _onContentSizeChange(this: Carousel, width: number) {
  if (!Number.isFinite(width)) return;
  this.loopContentWidth = width;
  this._startMeasuredLoopRoute();
}

/** Starts a deferred route after layout, unless browser input has displaced its source. */
export function _startMeasuredLoopRoute(this: Carousel) {
  const route = this.loopScroll;
  if (
    !route?.pending ||
    this.isWebTouching ||
    !hasMeasuredLoopRoute.call(this, route.contentWidth)
  )
    return;
  // The DOM can already have moved even if its scroll event is queued.
  const offset = Platform.OS === 'web' ? this._getVisibleOffset() : undefined;
  if (offset !== undefined && !isPendingWebRouteOffset(this, route, offset)) {
    this._interruptPendingWebRoute(offset);
    return;
  }
  route.pending = false;
  route.webFreeze = undefined;
  armLoopScrollFallback.call(this, route);
  startLoopRoute.call(this, route, offset);
}

/** Canonically places an unfinished route unless a user gesture still owns the strip. */
function armLoopScrollFallback(this: Carousel, route: LoopRoute) {
  clearTimeout(this.loopScrollTimer);
  this.loopScrollTimer = setTimeout(() => {
    if (route !== this.loopScroll) return;
    if (
      this.isDragHeld ||
      this.isWebTouching ||
      this.webScrollOffset !== undefined
    ) {
      armLoopScrollFallback.call(this, route);
      return;
    }
    this._placeCritical(route.page);
    this._setUpTimer();
  }, LOOP_SCROLL_FALLBACK);
}

export function _cancelLoopScroll(this: Carousel) {
  clearTimeout(this.loopScrollTimer);
  const hadLoopScroll = this.loopScroll !== undefined;
  this.loopScroll = undefined;
  return hadLoopScroll;
}

export function _removeExtraCopies(this: Carousel, hadLoopScroll = false) {
  if (!hadLoopScroll && !this.state.extraCopies) return;
  this.loopContentWidth = undefined;
  this.setState({ extraCopies: 0 });
}

/**
 * Jumps to the preferred slot without changing the selected page in state.
 * @param page - Zero-based logical page index.
 */
export function _placeCritical(this: Carousel, page: number) {
  const hadLoopScroll = this._cancelLoopScroll();
  this._scrollTo({ offset: this._getCriticalOffset(page), animated: false });
  this._removeExtraCopies(hadLoopScroll);
}
