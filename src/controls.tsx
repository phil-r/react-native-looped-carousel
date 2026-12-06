import React from 'react';
import {
  StyleSheet,
  Text,
  TouchableOpacity,
  TouchableWithoutFeedback,
  View
} from 'react-native';
import type Carousel from './Carousel.js';

/**
 * Shows the current page as a one-based number for display.
 * @param pageLength - Number of original slides, excluding copies.
 */
export function _renderPageInfo(this: Carousel, pageLength: number) {
  return (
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
}

/**
 * Renders one jump target per original slide. The active bullet is a no-op.
 * @param pageLength - Number of original slides, excluding copies.
 */
export function _renderBullets(this: Carousel, pageLength: number) {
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
}

/**
 * Overlays previous and next controls without swallowing taps between them.
 * @param pageLength - Number of original slides, excluding copies.
 */
export function _renderArrows(this: Carousel, pageLength: number) {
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
}

const styles = StyleSheet.create({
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
