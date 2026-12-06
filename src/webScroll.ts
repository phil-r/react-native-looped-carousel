import type { ComponentRef, WheelEvent } from 'react';
import { PixelRatio, Platform } from 'react-native';
import type {
  GestureResponderEvent,
  PointerEvent,
  ScrollView
} from 'react-native';
import type Carousel from './Carousel.js';
import type { LoopRoute } from './navigation.js';

const WEB_SCROLL_QUIET_PERIOD = 150;
const WEB_FREEZE_GRACE = 64;

/** A short-lived record of the compositor work replaced by a pending route. */
export interface WebFreeze {
  readonly source: number;
  readonly target: number;
  /** Original snapped position, even if a replacement route starts elsewhere. */
  readonly snappedOffset: number;
  readonly expires: number;
  sample?: number;
  pointerDown?: boolean;
}

/** A horizontal wheel sample associated with the offset preceding the packet. */
export interface WebWheelSample {
  at: number;
  delta: number;
  deltaMode: number;
  offset: number;
  single: boolean;
}

/** Browser coordinates, distinct from RN's page/location coordinates. */
export type WebTouchPoint = Pick<Touch, 'clientX' | 'clientY'>;

/** RN Web returns a DOM node where the native ref API returns a handle. */
function getWebScrollNode(
  scrollView: ComponentRef<typeof ScrollView> | null | undefined
) {
  return scrollView?.getScrollableNode?.() as unknown as
    HTMLElement | null | undefined;
}

/** RN Web uses `auto` for animated:false, which can inherit CSS smooth scrolling. */
export function freezeWebScroll(carousel: Carousel, offset: number) {
  const node = getWebScrollNode(carousel.scrollView);
  if (typeof node?.scroll !== 'function') return false;
  node.scroll({ top: 0, left: offset, behavior: 'instant' });
  return true;
}

export function recordWebFreeze(
  source: number,
  target: number,
  snappedOffset: number
): WebFreeze {
  return {
    source,
    target,
    snappedOffset,
    expires: Date.now() + WEB_FREEZE_GRACE
  };
}

/** Chrome can deliver another compositor frame even after an instant freeze. */
export function isPendingWebRouteOffset(
  carousel: Carousel,
  route: LoopRoute,
  offset: number
) {
  const tolerance = 1 / PixelRatio.get();
  if (Math.abs(offset - route.source) <= tolerance) return true;
  const freeze = route.webFreeze;
  if (!freeze) return false;
  // Only movement still on the superseded path can be an echo. After a few
  // frames, don't accept any new displacement, even on that path. An already
  // observed residual may still be there when the expanded strip measures.
  if (
    freeze.sample !== undefined &&
    Math.abs(offset - freeze.sample) <= tolerance
  )
    return true;
  if (freeze.pointerDown || Date.now() > freeze.expires) return false;
  const direction = Math.sign(freeze.target - freeze.source);
  // A queued frame can advance from the actual snapped slot, even if it
  // hasn't reached the pre-freeze offset. Keep using the old command's
  // direction and target, and don't excuse drift into a different page.
  const allowance = carousel.state.size.width / 2;
  if (
    !direction ||
    (offset - freeze.target) * direction > tolerance ||
    (offset - (freeze.sample ?? freeze.snappedOffset)) * direction <
      -tolerance ||
    Math.abs(offset - freeze.snappedOffset) >= allowance
  )
    return false;
  freeze.sample = offset;
  return true;
}

/** A pointer can disambiguate small scrollbar displacements from old motion. */
export function _onWebPointerDown(this: Carousel, event: PointerEvent) {
  const freeze = this.loopScroll?.webFreeze;
  if (freeze && event.nativeEvent.pointerType !== 'touch')
    freeze.pointerDown = true;
}

function browserTouch(event: GestureResponderEvent | undefined) {
  return event?.nativeEvent.touches[0] as unknown as WebTouchPoint | undefined;
}

/** Reads the physical web offset, or the last observed or placed native offset. */
export function _getVisibleOffset(
  this: Carousel,
  fallback = this.visibleOffset
) {
  const webOffset =
    Platform.OS === 'web'
      ? getWebScrollNode(this.scrollView)?.scrollLeft
      : undefined;
  return webOffset !== undefined && Number.isFinite(webOffset)
    ? webOffset
    : fallback;
}

export function _isTwoSlideWebLoop(this: Carousel) {
  return (
    Platform.OS === 'web' &&
    this.props.swipe &&
    this.props.isLooped &&
    this.state.childrenLength === 2
  );
}

export function _getWebLoopNode(this: Carousel) {
  if (!this._isTwoSlideWebLoop()) return;
  const node = getWebScrollNode(this.scrollView);
  if (typeof node?.scroll === 'function') return node;
}

function isNestedWebScroll(target: unknown, node: HTMLElement) {
  for (
    let child = target as HTMLElement | null | undefined;
    child && child !== node;
    child = child.parentElement
  ) {
    if (!(child.scrollWidth > child.clientWidth)) continue;
    const overflow =
      child.ownerDocument?.defaultView?.getComputedStyle(child).overflowX ??
      child.style?.overflowX;
    if (overflow === 'auto' || overflow === 'scroll') return true;
  }
  return false;
}

/** Tracks physical movement, rebases a user-owned edge crossing and schedules settlement. */
export function _trackWebScroll(
  this: Carousel,
  offset: number,
  direction: number,
  node?: HTMLElement
) {
  const {
    currentPage,
    size: { width }
  } = this.state;
  if (
    this.webScrollOffset === undefined &&
    this.animatedTarget === undefined &&
    offset === this._getCriticalOffset(currentPage)
  )
    return;

  this.webScrollOffset = offset;
  this._clearTimer();
  if (node) {
    // A packet by itself is not ownership: require matching movement of this
    // strip. Ongoing browser snap/momentum can then continue without input.
    const wheel = this.webWheel;
    const wheelMoved =
      wheel &&
      Date.now() - wheel.at < WEB_SCROLL_QUIET_PERIOD &&
      Math.sign(offset - wheel.offset) === direction &&
      Math.sign(wheel.delta) === direction;
    // Movement along the command's own path is not evidence that it was
    // interrupted. A wheel or touch that carries the strip away or beyond is.
    const target = this.animatedTarget;
    if (
      (wheelMoved || direction === this.webTouchDirection) &&
      (target === undefined || (offset - target) * direction > 0)
    ) {
      this.webGesture = true;
      this.animatedTarget = undefined;
    }
    this.webSkippedPage = undefined;
    if (this.webGesture) {
      const rightEdge = node.scrollWidth - node.clientWidth;
      const wall = direction === 1 ? rightEdge : 0;
      // DOM widths are rounded, but the scroll offset can be fractional.
      if (rightEdge > 2 * width && Math.abs(offset - wall) <= 1) {
        // Jump between equivalent copies without changing the logical page
        // or feeding the jump back into direction/prediction calculations.
        node.scroll({
          left: wall - direction * 2 * width,
          behavior: 'instant'
        });
        this.offset = this.webScrollOffset = node.scrollLeft;
        this.visibleOffset = this.offset;
        if (
          wheelMoved &&
          wheel.single &&
          this.webTouchDirection === undefined &&
          currentPage === (direction === 1 ? 1 : 0) &&
          Math.abs(wheel.offset - this._getCriticalOffset(currentPage)) <=
            1 / PixelRatio.get() &&
          (wheel.deltaMode !== 0 ||
            Math.abs(wheel.delta) > Math.abs(wall - wheel.offset))
        ) {
          this.webSkippedPage = currentPage;
        }
        this.webWheel = undefined;
      }
    }
  }
  scheduleWebSettle.call(this);
}

export function _interruptPendingWebRoute(this: Carousel, offset: number) {
  if (!this.loopScroll?.pending) return;
  this._cancelLoopScroll();
  this.animatedTarget = undefined;
  this.webScrollOffset = offset;
  scheduleWebSettle.call(this);
}

/** Records an uncancelled horizontal wheel packet without assuming it moved this strip. */
export function _onWebWheel(this: Carousel, event: WheelEvent<HTMLElement>) {
  const twoSlideNode = this._getWebLoopNode();
  const route = this.loopScroll?.pending ? this.loopScroll : undefined;
  const node = twoSlideNode ?? (route && getWebScrollNode(this.scrollView));
  if (!node || event.defaultPrevented || event.ctrlKey) return;
  const deltaMode = event.deltaMode ?? 0;
  const delta = event.deltaX || (event.shiftKey ? event.deltaY : 0);
  if (
    !Number.isFinite(delta) ||
    !delta ||
    (!event.shiftKey && Math.abs(event.deltaY) > Math.abs(delta)) ||
    isNestedWebScroll(event.target, node)
  )
    return;
  // Chromium can update scrollLeft on the compositor before delivering the
  // wheel event. Start from the preceding carousel sample, not the live DOM.
  const offset = this.webPlacedOffset ?? this.offset;
  const at = Date.now();
  const { scrollVersion } = this;
  // Let ancestor handlers finish before treating the packet as input.
  globalThis.queueMicrotask(() => {
    if (
      event.defaultPrevented ||
      event.nativeEvent?.defaultPrevented ||
      (twoSlideNode
        ? node !== this._getWebLoopNode()
        : node !== getWebScrollNode(this.scrollView))
    )
      return;
    if (!twoSlideNode) {
      if (route === this.loopScroll)
        this._interruptPendingWebRoute(this._getVisibleOffset());
      return;
    }
    const single =
      !this.webGesture &&
      !(this.webWheel && at - this.webWheel.at < WEB_SCROLL_QUIET_PERIOD);
    this.webWheel = {
      at,
      delta,
      deltaMode,
      offset:
        scrollVersion === this.scrollVersion
          ? offset
          : (this.webPlacedOffset ?? this.offset),
      single
    };
    this.webSkippedPage = undefined;
    if (this.webGesture) scheduleWebSettle.call(this);
  });
}

export function _onWebTouchStart(
  this: Carousel,
  event?: GestureResponderEvent
) {
  if (!this.props.swipe) return;
  const twoSlideNode = this._getWebLoopNode();
  const pending = this.loopScroll?.pending;
  const node =
    twoSlideNode ?? (pending ? getWebScrollNode(this.scrollView) : undefined);
  if (
    (node || pending) &&
    (event?.defaultPrevented ||
      (node && isNestedWebScroll(event?.target, node)))
  )
    return;
  this.webTouchStart =
    twoSlideNode || pending ? browserTouch(event) : undefined;
  this.webTouchDirection = undefined;
  this.webSkippedPage = undefined;
  this.isWebTouching = true;
  this._clearTimer();
  clearTimeout(this.webScrollTimer);
}

export function _onWebTouchMove(this: Carousel, event: GestureResponderEvent) {
  const start = this.webTouchStart;
  const touch = browserTouch(event);
  if (!this.isWebTouching || !start || !touch || event.defaultPrevented) return;
  const dx = start.clientX - touch.clientX;
  const dy = start.clientY - touch.clientY;
  if (Math.abs(dx) > Math.abs(dy)) {
    this._interruptPendingWebRoute(this._getVisibleOffset());
    this.webTouchDirection = Math.sign(dx);
  }
}

export function _onWebTouchEnd(this: Carousel, event: GestureResponderEvent) {
  if (!this.isWebTouching || event.nativeEvent.touches.length) return;
  this.isWebTouching = false;
  this.webTouchStart = undefined;
  if (this.loopScroll?.pending) {
    this._startMeasuredLoopRoute();
    return;
  }
  if (
    this.webScrollOffset === undefined &&
    this.webTouchDirection === undefined
  ) {
    this._setUpTimer();
  } else {
    scheduleWebSettle.call(this);
  }
}

/** Settles after a quiet period: RN Web does not emit native momentum callbacks. */
function scheduleWebSettle(this: Carousel) {
  clearTimeout(this.webScrollTimer);
  if (this.isWebTouching) return;
  this.webScrollTimer = setTimeout(() => {
    const node = this._getWebLoopNode();
    const { webScrollOffset, webSkippedPage } = this;
    const offset = this._getVisibleOffset(webScrollOffset);
    this._clearWebScroll();
    if (!this._canScroll()) return;
    if (webScrollOffset !== undefined) {
      this._settleScroll(
        offset,
        node && offset === webScrollOffset ? webSkippedPage : undefined
      );
    } else {
      this._setUpTimer();
    }
  }, WEB_SCROLL_QUIET_PERIOD);
}

export function _clearWebScroll(this: Carousel) {
  clearTimeout(this.webScrollTimer);
  const hadScroll = this.webScrollOffset !== undefined;
  this.webScrollOffset = undefined;
  this.webGesture = false;
  this.webWheel = undefined;
  this.webSkippedPage = undefined;
  this.webTouchDirection = undefined;
  return hadScroll;
}
