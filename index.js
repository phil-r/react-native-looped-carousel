import React, { Component } from 'react';
import {
  AccessibilityInfo,
  PixelRatio,
  Platform,
  StyleSheet,
  Text,
  ScrollView,
  TouchableOpacity,
  View,
  TouchableWithoutFeedback
} from 'react-native';

const PAGE_CHANGE_DELAY = 4000;
const MOMENTUM_START_GRACE = 48;
const WEB_SCROLL_QUIET_PERIOD = 150;

/** @typedef {import('react-native').NativeSyntheticEvent<import('react-native').NativeScrollEvent>} ScrollEvent */

/**
 * A horizontal pager with optional looping and autoplay.
 * Page indices refer to the original children, not their copies in the ScrollView.
 */
export default class Carousel extends Component {
  static defaultProps = {
    delay: PAGE_CHANGE_DELAY,
    autoplay: true,
    pageInfo: false,
    bullets: false,
    arrows: false,
    pageInfoBackgroundColor: 'rgba(0, 0, 0, 0.25)',
    pageInfoTextSeparator: ' / ',
    currentPage: 0,
    style: undefined,
    pageStyle: undefined,
    contentContainerStyle: undefined,
    pageInfoTextStyle: undefined,
    pageInfoBottomContainerStyle: undefined,
    bulletsContainerStyle: undefined,
    chosenBulletStyle: undefined,
    bulletStyle: undefined,
    arrowsContainerStyle: undefined,
    arrowStyle: undefined,
    leftArrowStyle: undefined,
    rightArrowStyle: undefined,
    leftArrowText: '',
    rightArrowText: '',
    onAnimateNextPage: undefined,
    onPageBeingChanged: undefined,
    swipe: true,
    isLooped: true
  };

  constructor(props) {
    super(props);
    this.state = {
      currentPage: props.currentPage,
      size: { width: 0, height: 0 },
      childrenLength: React.Children.toArray(props.children).length
    };
    this.offset = 0;
    this.nextPage = 0;
    this.scrollVersion = 0;
    this.ignoreUnownedCompletion = false;
  }

  componentDidMount() {
    // Avoid animation until we know the platform preference.
    this.reduceMotion = undefined;
    let active = true;
    let receivedChange = false;
    const subscription = AccessibilityInfo.addEventListener(
      'reduceMotionChanged',
      enabled => {
        if (!active) return;
        receivedChange = true;
        this._updateReduceMotion(enabled);
      }
    );
    this.stopObservingReduceMotion = () => {
      active = false;
      subscription.remove();
    };
    const applyInitialPreference = enabled => {
      if (active && !receivedChange) this._updateReduceMotion(enabled);
    };
    AccessibilityInfo.isReduceMotionEnabled().then(applyInitialPreference, () =>
      applyInitialPreference(false)
    );
  }

  componentDidUpdate(prevProps, prevState) {
    if (!Object.is(prevState.size.width, this.state.size.width)) {
      this._schedulePlacement();
    }

    const childrenLength = React.Children.toArray(this.props.children).length;
    const { childrenLength: previousLength, currentPage } = this.state;
    if (childrenLength !== previousLength) {
      this._clearTimer();
      const nextPage = Math.max(0, Math.min(currentPage, childrenLength - 1));
      // The first page's trailing copy moves when the count changes. Don't
      // interrupt an animation if its destination is still in the same slot.
      const needsPlacement =
        !previousLength ||
        nextPage !== currentPage ||
        this._getCriticalOffset(
          currentPage,
          previousLength,
          prevProps.isLooped
        ) !== this._getCriticalOffset(nextPage, childrenLength);
      // oxlint-disable-next-line react/no-did-update-set-state -- Reconcile only when the slide count changes, before scrolling to the clamped page.
      this.setState({ childrenLength, currentPage: nextPage }, () => {
        if (!childrenLength) this._cancelReleasedDrag();
        this._setUpTimer();
        if (needsPlacement) this._schedulePlacement();
        if (nextPage !== currentPage) {
          this._notifyPageChange(nextPage);
        }
      });
      return;
    }

    if (
      prevProps.isLooped !== this.props.isLooped &&
      this._getCriticalOffset(
        currentPage,
        childrenLength,
        prevProps.isLooped
      ) !== this._getCriticalOffset(currentPage)
    ) {
      this._schedulePlacement();
    }
    if (
      prevProps.autoplay !== this.props.autoplay ||
      prevProps.delay !== this.props.delay
    ) {
      if (this.props.autoplay) {
        this._setUpTimer();
      } else {
        this._clearTimer();
      }
    }
  }

  componentWillUnmount() {
    this.stopObservingReduceMotion();
    clearTimeout(this.placementTimer);
    this._clearReleaseSettle();
    this._clearWebScroll();
    this._clearTimer();
  }

  /** Applies a native Reduce Motion preference to autoplay and in-flight navigation. */
  _updateReduceMotion = enabled => {
    if (this.reduceMotion === enabled) return;
    this.reduceMotion = enabled;
    if (enabled) {
      this._clearTimer();
      // Finish any commanded animation at its canonical target. If layout
      // changed, the pending placement will use the new geometry instead.
      if (
        this.animatedTarget !== undefined &&
        this.placementTimer === undefined
      ) {
        this._scrollTo({ offset: this.animatedTarget, animated: false });
      }
    } else {
      this._setUpTimer();
    }
  };

  /**
   * Shares the loop-copy rule between layout and scroll calculations.
   * @param {number} childrenLength - Number of original children.
   * @param {boolean} [isLooped] - Loop setting for that set of children.
   * @returns {boolean} Whether the strip has two trailing copies.
   */
  _hasLoopClones = (childrenLength, isLooped = this.props.isLooped) =>
    childrenLength > 1 && isLooped;

  /** Builds fixed-width page slots, including loop copies or an empty placeholder. */
  _setUpPages() {
    const { size } = this.state;
    const { children: propsChildren, pageStyle } = this.props;
    const children = React.Children.toArray(propsChildren);
    const slot = (page, index, namespace) => {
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
    if (this._hasLoopClones(children.length)) {
      pages.push(slot(children[0], 0, 'copy'), slot(children[1], 1, 'copy'));
    }
    return pages;
  }

  /** @returns {number} The selected zero-based page, even while scrolling. */
  getCurrentPage() {
    return this.state.currentPage;
  }

  /**
   * Reports the selected page without updating state.
   * @param {number} currentPage - Zero-based logical page index.
   */
  _notifyPageChange = currentPage => {
    if (this.props.onAnimateNextPage) {
      this.props.onAnimateNextPage(currentPage);
    }
  };

  /**
   * Commits the selection before settling the scroll and notifying the caller.
   * @param {number} currentPage - Zero-based logical page index.
   * @param {() => void} [onCommit] - Scroll-settle work to run before notification.
   */
  _setCurrentPage = (currentPage, onCommit) => {
    this.setState({ currentPage }, () => {
      onCommit?.();
      this._notifyPageChange(currentPage);
    });
  };

  /** Pauses autoplay and invalidates deferred corrections from the previous scroll. */
  _onScrollBegin = () => {
    this.scrollVersion += 1;
    this.didBeginDrag = true;
    this.isDragHeld = true;
    this.animatedTarget = undefined;
    this.ignoreUnownedCompletion = false;
    this._clearReleaseSettle();
    this._clearTimer();
  };

  /** @param {ScrollEvent} event - Native finger-release event. */
  _onScrollEndDrag = event => {
    if (!this.isDragHeld) return;
    this.isDragHeld = false;
    if (!this._canScroll()) {
      this._cancelReleasedDrag();
      return;
    }
    const offset = event.nativeEvent.contentOffset?.x;
    if (!Number.isFinite(offset)) return;

    // iOS can release without either momentum event. Let native paging take
    // over first: zero velocity alone does not mean there won't be a snap.
    this.releaseOffset = offset;
    this.releaseTimer = setTimeout(() => {
      const finalOffset = this.releaseOffset;
      this._clearReleaseSettle();
      // Native momentum from this drag may still end at a different offset.
      this.ignoreUnownedCompletion = true;
      this._settleScroll(finalOffset);
    }, MOMENTUM_START_GRACE);
  };

  /** Cancels the release fallback and discards its last observed offset. */
  _clearReleaseSettle = () => {
    clearTimeout(this.releaseTimer);
    this.releaseOffset = undefined;
  };

  /** Lets native momentum settle the drag instead of the release fallback. */
  _onMomentumBegin = () => {
    if (!this.isDragHeld) this._clearReleaseSettle();
  };

  /** @returns {boolean} Whether there is a slide and a usable measured width. */
  _canScroll = () => {
    const {
      childrenLength,
      size: { width }
    } = this.state;
    return childrenLength > 0 && Number.isFinite(width) && width > 0;
  };

  /**
   * Settles the logical page and rearms autoplay, ignoring redundant native
   * completions caused by internal jumps.
   * @param {ScrollEvent} event - Native momentum-end event.
   */
  _onScrollEnd = event => {
    // Android can report cancellation of an older animation after drag begin.
    if (this.isDragHeld) return;
    // Offsets reported while placement is pending belong to the old geometry.
    if (this.placementTimer !== undefined && !this.didBeginDrag) return;

    const offset = event.nativeEvent.contentOffset?.x;
    if (!this._canScroll() || !Number.isFinite(offset)) return;

    this._settleScroll(offset);
  };

  /** Settles a drag or programmatic scroll using a validated offset. */
  _settleScroll = (offset, skippedPage) => {
    // Native scroll offsets are reported in DIP but can be rounded to pixels.
    const tolerance = 1 / PixelRatio.get();
    const isAlignedWith = target =>
      offset >= target - tolerance && offset <= target + tolerance;
    const didBeginDrag = this.didBeginDrag;
    const hasAnimatedTarget = this.animatedTarget !== undefined;
    // Native can report an older command's completion. Web instead settles
    // the latest observed offset, including when input interrupts a command.
    if (
      Platform.OS !== 'web' &&
      !didBeginDrag &&
      (hasAnimatedTarget
        ? !isAlignedWith(this.animatedTarget)
        : this.ignoreUnownedCompletion)
    ) {
      return;
    }

    this._clearReleaseSettle();
    let page = this._calculateCurrentPage(offset);
    const { currentPage } = this.state;
    // Only the isolated, clipped wheel packet can skip the starting copy.
    if (page === currentPage && skippedPage === page) page = 1 - page;
    const samePage = page === currentPage;
    const aligned = isAlignedWith(this._getCriticalOffset(page));
    // Native may emit a scroll-end event for an instant jump. Once aligned,
    // only a real drag or a pending animation needs to rearm autoplay.
    if (samePage && aligned && !didBeginDrag && !hasAnimatedTarget) {
      if (Platform.OS === 'web') this._setUpTimer();
      return;
    }

    this.didBeginDrag = false;
    this.animatedTarget = undefined;
    const scrollVersion = ++this.scrollVersion;
    const finishScroll = () => {
      // React can commit the page change after a newer drag or scroll command.
      if (scrollVersion !== this.scrollVersion) return;
      this._setUpTimer();
      if (!aligned) this._placeCritical(page);
    };
    if (samePage) {
      finishScroll();
      if (didBeginDrag) this._notifyPageChange(page);
    } else {
      this._setCurrentPage(page, finishScroll);
    }
  };

  /**
   * Reports a new predicted destination without committing the page selection.
   * @param {ScrollEvent} event - Native scroll event.
   */
  _onScroll = event => {
    const currentOffset = event.nativeEvent.contentOffset?.x;
    if (!this._canScroll() || !Number.isFinite(currentOffset)) return;

    if (this.releaseOffset !== undefined) this.releaseOffset = currentOffset;
    const node = this._getWebLoopNode();
    const previousOffset =
      (node ? this.webPlacedOffset : undefined) ?? this.offset;
    this.webPlacedOffset = undefined;
    if (
      node &&
      currentOffset === this.offset &&
      currentOffset === previousOffset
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
  };

  _isTwoSlideWebLoop = () =>
    Platform.OS === 'web' &&
    this.props.swipe &&
    this.props.isLooped &&
    this.state.childrenLength === 2;

  _getWebLoopNode = () => {
    if (!this._isTwoSlideWebLoop()) return;
    const node = this.scrollView?.getScrollableNode?.();
    if (typeof node?.scroll === 'function') return node;
  };

  _isNestedWebScroll = (target, node) => {
    for (
      let child = target;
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
  };

  _trackWebScroll = (offset, direction, node) => {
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
    this._scheduleWebSettle();
  };

  _onWebWheel = event => {
    const node = this._getWebLoopNode();
    if (!node || event.defaultPrevented || event.ctrlKey) return;
    const deltaMode = event.deltaMode ?? 0;
    const delta = event.deltaX || (event.shiftKey ? event.deltaY : 0);
    if (
      !Number.isFinite(delta) ||
      !delta ||
      (!event.shiftKey && Math.abs(event.deltaY) > Math.abs(delta)) ||
      this._isNestedWebScroll(event.target, node)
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
        node !== this._getWebLoopNode()
      )
        return;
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
      if (this.webGesture) this._scheduleWebSettle();
    });
  };

  _onWebTouchStart = event => {
    if (!this.props.swipe) return;
    const node = this._getWebLoopNode();
    if (
      node &&
      (event?.defaultPrevented || this._isNestedWebScroll(event?.target, node))
    )
      return;
    this.webTouchStart = node ? event?.nativeEvent.touches[0] : undefined;
    this.webTouchDirection = undefined;
    this.webSkippedPage = undefined;
    this.isWebTouching = true;
    this._clearTimer();
    clearTimeout(this.webScrollTimer);
  };

  _onWebTouchMove = event => {
    const start = this.webTouchStart;
    const touch = event.nativeEvent.touches[0];
    if (!this.isWebTouching || !start || !touch || event.defaultPrevented)
      return;
    const dx = start.clientX - touch.clientX;
    const dy = start.clientY - touch.clientY;
    if (Math.abs(dx) > Math.abs(dy)) this.webTouchDirection = Math.sign(dx);
  };

  _onWebTouchEnd = event => {
    if (!this.isWebTouching || event.nativeEvent.touches.length) return;
    this.isWebTouching = false;
    this.webTouchStart = undefined;
    if (
      this.webScrollOffset === undefined &&
      this.webTouchDirection === undefined
    ) {
      this._setUpTimer();
    } else {
      this._scheduleWebSettle();
    }
  };

  // RN Web reports browser scrolling through onScroll, not drag or momentum.
  _scheduleWebSettle = () => {
    clearTimeout(this.webScrollTimer);
    if (this.isWebTouching) return;
    this.webScrollTimer = setTimeout(() => {
      const node = this._getWebLoopNode();
      const { webScrollOffset, webSkippedPage } = this;
      const offset = node?.scrollLeft ?? webScrollOffset;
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
  };

  _clearWebScroll = () => {
    clearTimeout(this.webScrollTimer);
    const hadScroll = this.webScrollOffset !== undefined;
    this.webScrollOffset = undefined;
    this.webGesture = false;
    this.webWheel = undefined;
    this.webSkippedPage = undefined;
    this.webTouchDirection = undefined;
    return hadScroll;
  };

  /**
   * Measures the viewport and places the selected page at the new width.
   * @param {import('react-native').LayoutChangeEvent} event - Outer view layout.
   */
  _onLayout = event => {
    const { height, width } = event.nativeEvent.layout;
    this.setState(({ size }) =>
      Object.is(size.width, width) && Object.is(size.height, height)
        ? null
        : { size: { width, height } }
    );
  };

  /** Replaces any pending placement after the new layout reaches native. */
  _schedulePlacement = () => {
    clearTimeout(this.placementTimer);
    this.placementTimer = undefined;
    const canceledWebScroll = this._clearWebScroll();
    if (this._cancelReleasedDrag() || canceledWebScroll) this._setUpTimer();
    if (!this._canScroll()) return;
    // Let native layout apply the committed slot geometry before scrolling (RN #6849).
    this.placementTimer = setTimeout(() => {
      this.placementTimer = undefined;
      this._placeCritical(this.state.currentPage);
    }, 0);
  };

  /** Discards a released drag that no longer owns the selection. */
  _cancelReleasedDrag = () => {
    this._clearReleaseSettle();
    if (!this.didBeginDrag || this.isDragHeld) return false;
    this.didBeginDrag = false;
    this.ignoreUnownedCompletion = true;
    return true;
  };

  /** Cancels the pending autoplay tick without changing scroll state. */
  _clearTimer = () => {
    clearTimeout(this.timer);
  };

  /** Starts a fresh autoplay delay when motion is allowed and no drag is in progress. */
  _setUpTimer = () => {
    if (
      this.reduceMotion === false &&
      !this.didBeginDrag &&
      !this.isWebTouching &&
      this.webScrollOffset === undefined &&
      this.props.autoplay &&
      this.state.childrenLength > 1
    ) {
      this._clearTimer();
      this.timer = setTimeout(this._animateNextPage, this.props.delay);
    }
  };

  /**
   * Sends a native scroll command and records its target if it animates.
   * @param {object} options - Horizontal scroll command.
   * @param {number} options.offset - Target offset in DIP.
   * @param {boolean} options.animated - Whether to animate to the target.
   * @param {boolean} [options.nofix] - Skip the Android retry for an instant jump.
   */
  _scrollTo = ({ offset, animated, nofix }) => {
    if (this.scrollView && this._canScroll()) {
      this._clearWebScroll();
      this.scrollVersion += 1;
      if (
        this.animatedTarget !== undefined ||
        (!animated && (nofix || this.reduceMotion !== false))
      ) {
        this.ignoreUnownedCompletion = true;
      }
      this.animatedTarget = animated ? offset : undefined;
      this.scrollView.scrollTo({ y: 0, x: offset, animated });
      // Do not mistake this instant command for user motion if wheel arrives
      // before its scroll event. Prediction still sees that event normally.
      if (!animated) this.webPlacedOffset = this._getWebLoopNode()?.scrollLeft;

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
  };

  /** Advances one page, stopping at the end if looping is disabled. */
  _animateNextPage = () => {
    const { currentPage } = this.state;
    const nextPage = this._normalizePageNumber(currentPage + 1);

    if (!this.props.isLooped && nextPage < currentPage) {
      return;
    }
    this.animateToPage(nextPage);
  };

  /** Goes back one page, stopping at the start if looping is disabled. */
  _animatePreviousPage = () => {
    const { currentPage } = this.state;
    const nextPage = this._normalizePageNumber(currentPage - 1);

    if (!this.props.isLooped && nextPage > currentPage) {
      return;
    }
    this.animateToPage(nextPage);
  };

  /**
   * Selects a page by ref. If layout is pending, the first layout places it.
   * @param {number} page - The zero-based index of an existing child.
   */
  animateToPage = page => {
    const {
      currentPage,
      childrenLength,
      size: { width }
    } = this.state;
    if (!childrenLength) return;

    this._cancelReleasedDrag();
    const nextPage = this._normalizePageNumber(page);
    const hasLoopClones = this._hasLoopClones(childrenLength);
    this._clearTimer();
    if (nextPage === currentPage) {
      // Keep the existing callback and timer behavior for imperative navigation.
    } else if (this.reduceMotion !== false) {
      this._placeCritical(nextPage);
    } else if (nextPage === 0) {
      if (hasLoopClones) {
        // From the last page, the first copy is the next slot. Otherwise,
        // start from the end of the strip to approach that copy backward.
        if (currentPage !== childrenLength - 1) {
          this._scrollTo({
            offset: (childrenLength + 2) * width,
            animated: false,
            nofix: true
          });
        }
        this._scrollTo({ offset: childrenLength * width, animated: true });
      } else {
        this._scrollTo({ offset: 0, animated: true });
      }
    } else if (nextPage === 1) {
      // Jump from the trailing copy of page 0 to the start, then animate forward.
      if (currentPage === 0 && hasLoopClones) {
        this._scrollTo({ offset: 0, animated: false, nofix: true });
      }
      this._scrollTo({ offset: width, animated: true });
    } else {
      // The last page is already next to the trailing copy of page 0.
      // Other destinations are reached from the opening copy instead.
      if (currentPage === 0 && nextPage !== childrenLength - 1) {
        this._scrollTo({ offset: 0, animated: false, nofix: true });
      }
      this._scrollTo({ offset: nextPage * width, animated: true });
    }
    this._setCurrentPage(nextPage);
    // Start a fallback countdown in case native never reports animation end.
    this._setUpTimer();
  };

  /**
   * Jumps to the preferred slot without changing the selected page in state.
   * @param {number} page - Zero-based logical page index.
   */
  _placeCritical = page => {
    this._scrollTo({ offset: this._getCriticalOffset(page), animated: false });
  };

  /**
   * Finds the preferred slot, using the trailing copy of page 0 when looping.
   * @param {number} page - Zero-based logical page index.
   * @param {number} [childrenLength] - Override to compare old and new counts.
   * @param {boolean} [isLooped] - Loop setting for the supplied child count.
   * @returns {number} Horizontal offset in DIP.
   */
  _getCriticalOffset = (
    page,
    childrenLength = this.state.childrenLength,
    isLooped = this.props.isLooped
  ) => {
    const { width } = this.state.size;
    let slot = 0;
    if (page === 0 && this._hasLoopClones(childrenLength, isLooped)) {
      // In a loop, the canonical slot for page zero is just after the last slide.
      slot = childrenLength;
    } else if (page > 0 && page < childrenLength) {
      slot = page;
    }
    return slot * width;
  };

  /**
   * Maps loop copies and the step before page 0 back to logical indices.
   * @param {number} page - Physical slot or the adjacent navigation step.
   * @returns {number} Zero-based logical page index.
   */
  _normalizePageNumber = page => {
    const { childrenLength } = this.state;

    if (childrenLength === 1 || page === childrenLength) {
      return 0;
    } else if (page > childrenLength) {
      return 1;
    } else if (page < 0) {
      return childrenLength - 1;
    }
    return page;
  };

  /**
   * Resolves the closest logical page after the scroll settles.
   * @param {number} offset - Native horizontal content offset in DIP.
   * @returns {number} Zero-based logical page index.
   */
  _calculateCurrentPage = offset => {
    const { width } = this.state.size;
    const page = Math.round(offset / width);
    return this._normalizePageNumber(page);
  };

  /**
   * Predicts the destination from the last offset and direction of travel.
   * @param {'left' | 'right'} direction - Direction of the native offset change.
   * @returns {number} Predicted zero-based logical page index.
   */
  _calculateNextPage = direction => {
    const { width } = this.state.size;
    const ratio = this.offset / width;
    const page = direction === 'right' ? Math.ceil(ratio) : Math.floor(ratio);
    return this._normalizePageNumber(page);
  };

  /**
   * Shows the current page as a one-based number for display.
   * @param {number} pageLength - Number of original slides, excluding copies.
   */
  _renderPageInfo = pageLength => (
    <View
      style={[
        styles.pageInfoBottomContainer,
        this.props.pageInfoBottomContainerStyle
      ]}
      pointerEvents="none"
    >
      <View style={styles.pageInfoContainer}>
        <View
          style={[
            styles.pageInfoPill,
            { backgroundColor: this.props.pageInfoBackgroundColor }
          ]}
        >
          <Text style={[styles.pageInfoText, this.props.pageInfoTextStyle]}>
            {`${this.state.currentPage + 1}${this.props.pageInfoTextSeparator}${pageLength}`}
          </Text>
        </View>
      </View>
    </View>
  );

  /**
   * Renders one jump target per original slide. The active bullet is a no-op.
   * @param {number} pageLength - Number of original slides, excluding copies.
   */
  _renderBullets = pageLength => {
    const { getBulletAccessibilityLabel, chosenBulletStyle, bulletStyle } =
      this.props;
    const bullets = [];
    for (let i = 0; i < pageLength; i += 1) {
      const selected = i === this.state.currentPage;
      bullets.push(
        <TouchableWithoutFeedback
          accessibilityRole="button"
          accessibilityLabel={
            getBulletAccessibilityLabel?.(i, pageLength) ??
            `Go to slide ${i + 1} of ${pageLength}`
          }
          accessibilityState={{ selected }}
          onPress={() => {
            if (i !== this.state.currentPage) this.animateToPage(i);
          }}
          key={`bullet${i}`}
        >
          <View style={[styles.controlTarget, styles.bulletTarget]}>
            <View
              style={
                selected
                  ? [styles.chosenBullet, chosenBulletStyle]
                  : [styles.bullet, bulletStyle]
              }
            />
          </View>
        </TouchableWithoutFeedback>
      );
    }
    return (
      <View
        style={[styles.bullets, this.props.bulletsContainerStyle]}
        pointerEvents="box-none"
      >
        {bullets}
      </View>
    );
  };

  /**
   * Overlays previous and next controls without swallowing taps between them.
   * @param {number} pageLength - Number of original slides, excluding copies.
   */
  _renderArrows = pageLength => {
    const { currentPage } = this.state;
    const {
      arrowsContainerStyle,
      arrowStyle,
      isLooped,
      leftArrowAccessibilityLabel,
      rightArrowAccessibilityLabel,
      leftArrowStyle,
      rightArrowStyle,
      leftArrowText,
      rightArrowText
    } = this.props;
    const previousDisabled = pageLength < 2 || (!isLooped && currentPage <= 0);
    const nextDisabled =
      pageLength < 2 || (!isLooped && currentPage >= pageLength - 1);
    const buttonStyle = [styles.controlTarget, arrowStyle];
    return (
      <View style={styles.arrows} pointerEvents="box-none">
        <View
          style={[styles.arrowsContainer, arrowsContainerStyle]}
          pointerEvents="box-none"
        >
          <TouchableOpacity
            accessibilityRole="button"
            accessibilityLabel={leftArrowAccessibilityLabel ?? 'Previous slide'}
            accessibilityState={{ disabled: previousDisabled }}
            disabled={previousDisabled}
            onPress={this._animatePreviousPage}
            style={buttonStyle}
          >
            <Text style={leftArrowStyle}>{leftArrowText || 'Left'}</Text>
          </TouchableOpacity>
          <TouchableOpacity
            accessibilityRole="button"
            accessibilityLabel={rightArrowAccessibilityLabel ?? 'Next slide'}
            accessibilityState={{ disabled: nextDisabled }}
            disabled={nextDisabled}
            onPress={this._animateNextPage}
            style={buttonStyle}
          >
            <Text style={rightArrowStyle}>{rightArrowText || 'Right'}</Text>
          </TouchableOpacity>
        </View>
      </View>
    );
  };

  render() {
    const contents = this._setUpPages();

    const containerProps = {
      onLayout: this._onLayout,
      style: [this.props.style]
    };

    const { size, childrenLength } = this.state;
    const twoSlideWebLoop = this._isTwoSlideWebLoop();
    const webScrollProps = Platform.OS === 'web' && {
      // The exact wall must be observable without skipping a compositor frame.
      scrollEventThrottle: twoSlideWebLoop ? 1 : 16,
      onWheel: twoSlideWebLoop ? this._onWebWheel : undefined,
      onTouchMove: twoSlideWebLoop ? this._onWebTouchMove : undefined,
      onTouchStart: this._onWebTouchStart,
      onTouchEnd: this._onWebTouchEnd,
      onTouchCancel: this._onWebTouchEnd
    };

    return (
      <View {...containerProps}>
        <ScrollView
          {...webScrollProps}
          ref={c => {
            this.scrollView = c;
          }}
          onScrollBeginDrag={webScrollProps ? undefined : this._onScrollBegin}
          onScrollEndDrag={webScrollProps ? undefined : this._onScrollEndDrag}
          onMomentumScrollBegin={
            webScrollProps ? undefined : this._onMomentumBegin
          }
          onMomentumScrollEnd={webScrollProps ? undefined : this._onScrollEnd}
          onScroll={this._onScroll}
          alwaysBounceHorizontal={false}
          alwaysBounceVertical={false}
          contentInset={{ top: 0 }}
          automaticallyAdjustContentInsets={false}
          showsHorizontalScrollIndicator={false}
          horizontal
          pagingEnabled
          bounces={false}
          scrollEnabled={this.props.swipe}
          keyboardShouldPersistTaps={this.props.keyboardShouldPersistTaps}
          contentContainerStyle={[
            styles.horizontalScroll,
            this.props.contentContainerStyle,
            {
              width:
                size.width *
                (childrenLength +
                  (this._hasLoopClones(childrenLength) ? 2 : 0)),
              height: size.height
            }
          ]}
        >
          {contents}
        </ScrollView>
        {this.props.arrows && this._renderArrows(this.state.childrenLength)}
        {this.props.bullets && this._renderBullets(this.state.childrenLength)}
        {this.props.pageInfo && this._renderPageInfo(this.state.childrenLength)}
      </View>
    );
  }
}

const styles = StyleSheet.create({
  horizontalScroll: {
    position: 'absolute'
  },
  pageInfoBottomContainer: {
    position: 'absolute',
    bottom: 20,
    left: 0,
    right: 0,
    backgroundColor: 'transparent'
  },
  pageInfoContainer: {
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'transparent'
  },
  pageInfoPill: {
    width: 80,
    height: 20,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center'
  },
  pageInfoText: {
    textAlign: 'center'
  },
  bullets: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: 'transparent',
    alignItems: 'center',
    justifyContent: 'center',
    flexDirection: 'row',
    flexWrap: 'wrap'
  },
  controlTarget: {
    minWidth: 48,
    minHeight: 48,
    justifyContent: 'center'
  },
  bulletTarget: {
    alignItems: 'center'
  },
  arrows: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    top: 0,
    backgroundColor: 'transparent'
  },
  arrowsContainer: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between'
  },
  chosenBullet: {
    margin: 10,
    width: 10,
    height: 10,
    borderRadius: 20,
    backgroundColor: 'white'
  },
  bullet: {
    margin: 10,
    width: 10,
    height: 10,
    borderRadius: 20,
    backgroundColor: 'transparent',
    borderColor: 'white',
    borderWidth: 1
  }
});
