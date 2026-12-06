import { mock } from 'bun:test';
import type {
  AccessibilityRole,
  AccessibilityState,
  Insets,
  NativeScrollEvent,
  ScrollViewProps,
  StyleProp,
  ViewStyle
} from 'react-native';
import type { TestInstance, TestNode } from 'test-renderer';

// Stub only native hosts; React still runs rendering, refs and lifecycles.
export const native = {
  AccessibilityInfo: {
    addEventListener:
      mock<
        (
          event: 'reduceMotionChanged',
          listener: (enabled: boolean) => void
        ) => { remove(): void }
      >(),
    isReduceMotionEnabled: mock<() => Promise<boolean>>()
  },
  Platform: { OS: 'ios' },
  PixelRatio: { get: () => 3 },
  StyleSheet: { create: <T>(styles: T) => styles },
  ScrollView: 'ScrollView',
  Text: 'Text',
  TouchableOpacity: 'TouchableOpacity',
  TouchableWithoutFeedback: 'TouchableWithoutFeedback',
  View: 'View'
};

// The renderer exposes untyped host props. Describe only the fields and event
// payloads this fixture reads or sends, not full RN/DOM synthetic events.
export function hostProps<Props>(node: TestNode): Props {
  return host(node).props as Props;
}

export function host(node: TestNode): TestInstance {
  if (!node || typeof node === 'string')
    throw new Error('Expected a host node');
  return node;
}

export function textContent(node: TestNode): string {
  if (typeof node !== 'string') throw new Error('Expected a text node');
  return node;
}

export interface LayoutHostProps {
  onLayout(event: {
    nativeEvent: { layout: { width: number; height: number } };
  }): void;
}

type Mutable<T> = { -readonly [Key in keyof T]: T[Key] };
type ScrollEvent = {
  nativeEvent: Mutable<
    Pick<
      NativeScrollEvent,
      'contentOffset' | 'velocity' | 'targetContentOffset'
    >
  >;
};

export const scrollEvent = (x: number): ScrollEvent => ({
  nativeEvent: { contentOffset: { x, y: 0 } }
});

export interface WheelSample {
  deltaX?: number;
  deltaY?: number;
  ctrlKey?: boolean;
  defaultPrevented?: boolean;
  target?: {
    scrollWidth: number;
    clientWidth: number;
    style: { overflowX: string };
    parentElement?: { scrollLeft: number };
  };
}

type TouchSample = {
  nativeEvent: { touches: { clientX: number; clientY: number }[] };
};

export interface ScrollHostProps {
  keyboardShouldPersistTaps?: ScrollViewProps['keyboardShouldPersistTaps'];
  contentContainerStyle: { width?: number }[];
  onScrollBeginDrag?: () => void;
  onScroll(event: ScrollEvent): void;
  onScrollEndDrag?: (event: ScrollEvent) => void;
  onMomentumScrollBegin?: (event: ScrollEvent) => void;
  onMomentumScrollEnd?: (event: ScrollEvent) => void;
  onContentSizeChange?: (width: number, height: number) => void;
  onWheel?: (event: WheelSample) => void;
  onTouchStart?: (event?: TouchSample) => void;
  onTouchMove?: (event: TouchSample) => void;
  onTouchEnd?: (event: TouchSample) => void;
  onTouchCancel?: (event: TouchSample) => void;
}

export type HostStyle = StyleProp<ViewStyle>;

export interface ControlHostProps {
  accessibilityRole?: AccessibilityRole;
  accessibilityLabel?: string;
  accessibilityState: AccessibilityState;
  disabled?: boolean;
  hitSlop?: Insets;
  style?: HostStyle;
  onPress(): void;
}
