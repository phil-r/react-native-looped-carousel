import type { ReactNode } from 'react';
import type {
  ColorValue,
  ScrollViewProps,
  StyleProp,
  TextStyle,
  ViewStyle
} from 'react-native';

/** Props for the horizontal pager. Page indices are zero-based. */
export interface CarouselProps {
  /** Slides in their display order. Use stable keys for slides you reorder. */
  children?: ReactNode;
  /** Style for the outer viewport, which determines the measured slide size. */
  style?: StyleProp<ViewStyle>;
  /** Style for the content inside each fixed-size slide slot. */
  pageStyle?: StyleProp<ViewStyle>;
  /** Style for the inner scroll-view content container. */
  contentContainerStyle?: StyleProp<ViewStyle>;
  /** Whether to advance automatically when Reduce Motion is off. Defaults to `true`. */
  autoplay?: boolean;
  /** Delay in milliseconds between automatic advances. Defaults to `4000`. */
  delay?: number;
  /** Initial logical page. Defaults to `0`; later prop changes do not navigate. */
  currentPage?: number;
  /** Called with the selected logical page after committing a selection. */
  onAnimateNextPage?: ((index: number) => void) | null;
  /** Called when the predicted destination of a scroll changes. */
  onPageBeingChanged?: ((index: number) => void) | null;
  /** Whether the user can swipe between slides. Defaults to `true`. */
  swipe?: boolean;
  /** Whether to wrap between the first and last slides. Defaults to `true`. */
  isLooped?: boolean;
  /** How the underlying scroll view handles taps while the keyboard is open. */
  keyboardShouldPersistTaps?: ScrollViewProps['keyboardShouldPersistTaps'];

  /** Whether to show the page counter. Defaults to `false`. */
  pageInfo?: boolean;
  /** Background color of the page counter pill. Defaults to `rgba(0, 0, 0, 0.25)`. */
  pageInfoBackgroundColor?: ColorValue;
  /** Separator between the one-based page number and total. Defaults to ` / `. */
  pageInfoTextSeparator?: string;
  /** Style for the page counter's bottom container. */
  pageInfoBottomContainerStyle?: StyleProp<ViewStyle>;
  /** Style for the page counter text. */
  pageInfoTextStyle?: StyleProp<TextStyle>;

  /** Whether to show one jump target per slide. Defaults to `false`. */
  bullets?: boolean;
  /** Style for the bullet controls' container. */
  bulletsContainerStyle?: StyleProp<ViewStyle>;
  /** Style for the selected dot, not its touch target. */
  chosenBulletStyle?: StyleProp<ViewStyle>;
  /** Style for an unselected dot, not its touch target. */
  bulletStyle?: StyleProp<ViewStyle>;
  /** Provides a screen reader label from the zero-based index and total. Nullish results use the default. */
  getBulletAccessibilityLabel?:
    ((index: number, pageCount: number) => string | null | undefined) | null;

  /** Whether to show previous and next controls. Defaults to `false`. */
  arrows?: boolean;
  /** Style for the arrow controls' container. */
  arrowsContainerStyle?: StyleProp<ViewStyle>;
  /** Style shared by both arrow touch targets. */
  arrowStyle?: StyleProp<ViewStyle>;
  /** Style for the previous arrow's text. */
  leftArrowStyle?: StyleProp<TextStyle>;
  /** Style for the next arrow's text. */
  rightArrowStyle?: StyleProp<TextStyle>;
  /** Content of the previous arrow's text element. Falsy values display `Left`. */
  leftArrowText?: ReactNode;
  /** Content of the next arrow's text element. Falsy values display `Right`. */
  rightArrowText?: ReactNode;
  /** Screen reader label for the previous arrow. Defaults to `Previous slide`. */
  leftArrowAccessibilityLabel?: string | null;
  /** Screen reader label for the next arrow. Defaults to `Next slide`. */
  rightArrowAccessibilityLabel?: string | null;
}
