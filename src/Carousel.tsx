import React, { Component } from 'react';
import type { ComponentRef } from 'react';
import { Platform, StyleSheet, ScrollView, View } from 'react-native';
import type { LayoutChangeEvent } from 'react-native';
import { _clearTimer, _setUpTimer, observeReduceMotion } from './autoplay.js';
import { _renderArrows, _renderBullets, _renderPageInfo } from './controls.js';
import {
  calculateCurrentPage,
  calculateNextPage,
  getCriticalOffset,
  getLoopCopyCount,
  hasLoopClones,
  normalizePageNumber
} from './geometry.js';
import {
  _navigateToPage,
  _onContentSizeChange,
  _startMeasuredLoopRoute,
  _cancelLoopScroll,
  _removeExtraCopies,
  _placeCritical
} from './navigation.js';
import type { LoopRoute } from './navigation.js';
import { renderPages } from './renderPages.js';
import {
  _onScrollBegin,
  _onScrollEndDrag,
  _clearReleaseSettle,
  _onMomentumBegin,
  _canScroll,
  _onScrollEnd,
  _settleScroll,
  _onScroll,
  _cancelReleasedDrag,
  _scrollTo
} from './scroll.js';
import type { NativeMomentum } from './scroll.js';
import {
  _isTwoSlideWebLoop,
  _getWebLoopNode,
  _trackWebScroll,
  _interruptPendingWebRoute,
  _onWebWheel,
  _onWebPointerDown,
  _onWebTouchStart,
  _onWebTouchMove,
  _onWebTouchEnd,
  _clearWebScroll,
  _getVisibleOffset
} from './webScroll.js';
import type { WebTouchPoint, WebWheelSample } from './webScroll.js';
import type { CarouselProps } from './types.js';

const PAGE_CHANGE_DELAY = 4000;
type Timer = ReturnType<typeof setTimeout>;

/** The measured size shared by page slots and the scrollable strip. */
export interface ViewportSize {
  width: number;
  height: number;
}

type CarouselState = {
  currentPage: number;
  extraCopies: number;
  size: ViewportSize;
  childrenLength: number;
};

/**
 * A horizontal pager with optional looping and autoplay.
 * Page indices refer to the original children, not their copies in the ScrollView.
 */
export default class Carousel extends Component<CarouselProps, CarouselState> {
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
  } satisfies CarouselProps;

  // Transient refs, samples and timers stay off React state to avoid rendering.
  /** @internal */
  declare scrollView: ComponentRef<typeof ScrollView> | null | undefined;
  /** @internal */
  declare placementTimer: Timer | undefined;
  /** @internal */
  declare pendingPlacementPage: number | undefined;

  // Native commands and scroll samples.
  /** @internal */
  declare offset: number;
  /**
   * Last observed or instantly placed offset; never the eager animation target.
   * @internal
   */
  declare visibleOffset: number;
  /** @internal */
  declare nextPage: number;
  /** @internal */
  declare scrollVersion: number;
  /** @internal */
  declare ignoreUnownedCompletion: boolean;
  /** @internal */
  declare animatedTarget: number | undefined;
  /** @internal */
  declare supersededAnimatedTarget: number | undefined;
  /** @internal */
  declare nativeMomentum: NativeMomentum | undefined;
  /** @internal */
  declare didBeginDrag: boolean | undefined;
  /** @internal */
  declare isDragHeld: boolean | undefined;
  /** @internal */
  declare releaseOffset: number | undefined;
  /** @internal */
  declare releaseTimer: Timer | undefined;

  // Loop navigation and content measurement.
  /** @internal */
  declare loopScroll: LoopRoute | undefined;
  /** @internal */
  declare loopContentWidth: number | undefined;
  /** @internal */
  declare loopScrollTimer: Timer | undefined;

  // Autoplay and its motion preference subscription.
  /** @internal */
  declare reduceMotion: boolean | undefined;
  /** @internal */
  declare stopObservingReduceMotion: () => void;
  /** @internal */
  declare timer: Timer | undefined;

  // Browser gesture ownership and quiet-period settlement.
  /** @internal */
  declare webPlacedOffset: number | undefined;
  /** @internal */
  declare webScrollOffset: number | undefined;
  /** @internal */
  declare webScrollTimer: Timer | undefined;
  /** @internal */
  declare webGesture: boolean | undefined;
  /** @internal */
  declare webWheel: WebWheelSample | undefined;
  /** @internal */
  declare webSkippedPage: number | undefined;
  /** @internal */
  declare isWebTouching: boolean | undefined;
  /** @internal */
  declare webTouchStart: WebTouchPoint | undefined;
  /** @internal */
  declare webTouchDirection: number | undefined;

  constructor(props: CarouselProps) {
    super(props);
    this.state = {
      currentPage:
        props.currentPage === undefined
          ? Carousel.defaultProps.currentPage
          : props.currentPage,
      extraCopies: 0,
      size: { width: 0, height: 0 },
      childrenLength: React.Children.toArray(props.children).length
    };
    this.offset = 0;
    this.visibleOffset = 0;
    this.nextPage = 0;
    this.scrollVersion = 0;
    this.ignoreUnownedCompletion = false;
  }

  componentDidMount() {
    observeReduceMotion.call(this);
  }

  componentDidUpdate(prevProps: CarouselProps, prevState: CarouselState) {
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
        this.state.extraCopies > 0 ||
        this.loopScroll !== undefined ||
        (this.animatedTarget !== undefined &&
          this.animatedTarget !==
            this._getCriticalOffset(nextPage, childrenLength)) ||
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
      (this.state.extraCopies > 0 ||
        this.loopScroll !== undefined ||
        (this.animatedTarget !== undefined &&
          this.animatedTarget !== this._getCriticalOffset(currentPage)) ||
        this._getCriticalOffset(
          currentPage,
          childrenLength,
          prevProps.isLooped
        ) !== this._getCriticalOffset(currentPage))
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
    this._cancelLoopScroll();
    this._clearReleaseSettle();
    this._clearWebScroll();
    this._clearTimer();
  }

  /** Returns the selected zero-based page, even while scrolling. */
  getCurrentPage() {
    return this.state.currentPage;
  }

  /**
   * Reports the selected page without updating state.
   * @param currentPage - Zero-based logical page index.
   * @internal
   */
  _notifyPageChange = (currentPage: number) => {
    if (this.props.onAnimateNextPage) {
      this.props.onAnimateNextPage(currentPage);
    }
  };

  /**
   * Commits the selection before settling the scroll and notifying the caller.
   * @param currentPage - Zero-based logical page index.
   * @param onCommit - Scroll-settle work to run before notification.
   * @internal
   */
  _setCurrentPage = (currentPage: number, onCommit?: () => void) => {
    this.setState({ currentPage }, () => {
      onCommit?.();
      this._notifyPageChange(currentPage);
    });
  };

  /**
   * Measures the viewport and places the selected page at the new width.
   * @param event - Outer view layout.
   * @internal
   */
  private _onLayout = (event: LayoutChangeEvent) => {
    const { height, width } = event.nativeEvent.layout;
    this.setState(({ size }) =>
      Object.is(size.width, width) && Object.is(size.height, height)
        ? null
        : { size: { width, height } }
    );
  };

  /**
   * Replaces any pending placement after the new layout reaches native.
   * @internal
   */
  private _schedulePlacement = () => {
    const hadLoopScroll = this._cancelLoopScroll();
    this.nativeMomentum = undefined;
    clearTimeout(this.placementTimer);
    this.placementTimer = undefined;
    this.pendingPlacementPage = undefined;
    const canceledWebScroll = this._clearWebScroll();
    if (this._cancelReleasedDrag() || canceledWebScroll || hadLoopScroll)
      this._setUpTimer();
    if (!this._canScroll()) {
      this._removeExtraCopies();
      return;
    }
    // Let native layout apply the committed slot geometry before scrolling (RN #6849).
    this.placementTimer = setTimeout(() => {
      const page = this.pendingPlacementPage ?? this.state.currentPage;
      this.placementTimer = undefined;
      this.pendingPlacementPage = undefined;
      this._placeCritical(page);
    }, 0);
  };

  /** Advances one page, stopping at the end if looping is disabled. */
  _animateNextPage = () => {
    const { currentPage } = this.state;
    const nextPage = this._normalizePageNumber(currentPage + 1);

    if (!this.props.isLooped && nextPage < currentPage) {
      return;
    }
    this._navigateToPage(nextPage, 1);
  };

  /** Goes back one page, stopping at the start if looping is disabled. */
  _animatePreviousPage = () => {
    const { currentPage } = this.state;
    const nextPage = this._normalizePageNumber(currentPage - 1);

    if (!this.props.isLooped && nextPage > currentPage) {
      return;
    }
    this._navigateToPage(nextPage, -1);
  };

  /**
   * Selects a page by ref. If layout is pending, the first layout places it.
   * @param page - The zero-based index of an existing child.
   */
  animateToPage = (page: number) => this._navigateToPage(page);

  // Bind the domain handlers once, including callbacks passed to React Native.
  /** @internal */
  _clearTimer = _clearTimer.bind(this);
  /** @internal */
  _setUpTimer = _setUpTimer.bind(this);

  /** @internal */
  _onScrollBegin = _onScrollBegin.bind(this);
  /** @internal */
  _onScrollEndDrag = _onScrollEndDrag.bind(this);
  /** @internal */
  _clearReleaseSettle = _clearReleaseSettle.bind(this);
  /** @internal */
  _onMomentumBegin = _onMomentumBegin.bind(this);
  /** @internal */
  _canScroll = _canScroll.bind(this);
  /** @internal */
  _onScrollEnd = _onScrollEnd.bind(this);
  /** @internal */
  _settleScroll = _settleScroll.bind(this);
  /** @internal */
  _onScroll = _onScroll.bind(this);
  /** @internal */
  _cancelReleasedDrag = _cancelReleasedDrag.bind(this);
  /** @internal */
  _scrollTo = _scrollTo.bind(this);

  /** @internal */
  _isTwoSlideWebLoop = _isTwoSlideWebLoop.bind(this);
  /** @internal */
  _getWebLoopNode = _getWebLoopNode.bind(this);
  /** @internal */
  _trackWebScroll = _trackWebScroll.bind(this);
  /** @internal */
  _interruptPendingWebRoute = _interruptPendingWebRoute.bind(this);
  /** @internal */
  _onWebWheel = _onWebWheel.bind(this);
  /** @internal */
  _onWebPointerDown = _onWebPointerDown.bind(this);
  /** @internal */
  _onWebTouchStart = _onWebTouchStart.bind(this);
  /** @internal */
  _onWebTouchMove = _onWebTouchMove.bind(this);
  /** @internal */
  _onWebTouchEnd = _onWebTouchEnd.bind(this);
  /** @internal */
  _clearWebScroll = _clearWebScroll.bind(this);
  /** @internal */
  _getVisibleOffset = _getVisibleOffset.bind(this);

  /** @internal */
  _navigateToPage = _navigateToPage.bind(this);
  /** @internal */
  _onContentSizeChange = _onContentSizeChange.bind(this);
  /** @internal */
  _startMeasuredLoopRoute = _startMeasuredLoopRoute.bind(this);
  /** @internal */
  _cancelLoopScroll = _cancelLoopScroll.bind(this);
  /** @internal */
  _removeExtraCopies = _removeExtraCopies.bind(this);
  /** @internal */
  _placeCritical = _placeCritical.bind(this);

  /** @internal */
  _renderPageInfo = _renderPageInfo.bind(this);
  /** @internal */
  _renderArrows = _renderArrows.bind(this);
  /** @internal */
  _renderBullets = _renderBullets.bind(this);

  /** @internal */
  _hasLoopClones = (childrenLength: number, isLooped = this.props.isLooped) =>
    hasLoopClones(childrenLength, isLooped);

  /** @internal */
  private _getLoopCopyCount = (childrenLength: number) =>
    getLoopCopyCount(
      childrenLength,
      this.props.isLooped,
      this.state.extraCopies
    );

  /** @internal */
  _getCriticalOffset = (
    page: number,
    childrenLength = this.state.childrenLength,
    isLooped = this.props.isLooped
  ) => getCriticalOffset(page, this.state.size.width, childrenLength, isLooped);

  /** @internal */
  _normalizePageNumber = (page: number) =>
    normalizePageNumber(page, this.state.childrenLength);

  /** @internal */
  _calculateCurrentPage = (offset: number) =>
    calculateCurrentPage(
      offset,
      this.state.size.width,
      this.state.childrenLength,
      this.state.extraCopies
    );

  /** @internal */
  _calculateNextPage = (direction: 'left' | 'right') =>
    calculateNextPage(
      direction,
      this.offset,
      this.state.size.width,
      this.state.childrenLength,
      this.state.extraCopies
    );

  /** @internal */
  private _setUpPages() {
    return renderPages(
      this.state.size,
      this.props.children,
      this.props.pageStyle,
      this.props.isLooped,
      this.state.extraCopies
    );
  }

  render(): React.ReactElement {
    const contents = this._setUpPages();

    const containerProps = {
      onLayout: this._onLayout,
      style: [this.props.style]
    };

    const { size, childrenLength } = this.state;
    const twoSlideWebLoop = this._isTwoSlideWebLoop();
    const listenForWebInput =
      twoSlideWebLoop || (this.props.swipe && this.loopScroll?.pending);
    const webFreeze = this.loopScroll?.webFreeze;
    const webScrollProps = Platform.OS === 'web' && {
      // A wall crossing or final superseded frame cannot be inferred if RNW
      // throttles away the only event at that offset.
      scrollEventThrottle: twoSlideWebLoop || webFreeze ? 1 : 16,
      onWheel: listenForWebInput ? this._onWebWheel : undefined,
      onPointerDown: webFreeze ? this._onWebPointerDown : undefined,
      onTouchMove: listenForWebInput ? this._onWebTouchMove : undefined,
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
          onContentSizeChange={this._onContentSizeChange}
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
                (childrenLength + this._getLoopCopyCount(childrenLength)),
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
  }
});
