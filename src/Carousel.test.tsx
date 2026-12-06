import { afterEach, beforeEach, expect, mock, test } from 'bun:test';
import { mock as nodeMock } from 'node:test';
import React, { act } from 'react';
import type { ReactElement, ReactNode, Ref } from 'react';
import { createRoot } from 'test-renderer';
import type { Root, TestInstance } from 'test-renderer';
import type { CarouselProps, CarouselRef } from './index.js';
import {
  host,
  hostProps,
  native,
  scrollEvent,
  textContent
} from '../tests/native-hosts.js';
import type {
  ControlHostProps,
  HostStyle,
  LayoutHostProps,
  ScrollHostProps,
  WheelSample
} from '../tests/native-hosts.js';

mock.module('react-native', () => native);
const { default: Carousel } = await import('./index.js');
const { Text, View } = await import('react-native');
const { AccessibilityInfo, ScrollView } = native;

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined;
}

type ScrollCommand = { x: number; y: number; animated: boolean };
type WebScrollCommand = { left: number; behavior: 'instant' };

const mockPageCallback = () => mock<(page: number) => void>();

let removeReduceMotionSubscription: ReturnType<typeof mock<() => void>>;
let reduceMotionChanged: (enabled: boolean) => void;
let root: Root;
let scrollTo: ReturnType<typeof mock<(command: ScrollCommand) => void>>;
let webNode: { scrollLeft: number } | undefined;
let previousActEnvironment: boolean | undefined;
beforeEach(() => {
  previousActEnvironment = globalThis.IS_REACT_ACT_ENVIRONMENT;
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  removeReduceMotionSubscription = mock<() => void>();
  AccessibilityInfo.addEventListener
    .mockReset()
    .mockImplementation((_, listener) => {
      reduceMotionChanged = listener;
      return { remove: removeReduceMotionSubscription };
    });
  AccessibilityInfo.isReduceMotionEnabled.mockReset().mockResolvedValue(false);
  webNode = undefined;
  scrollTo = mock(({ x, animated }) => {
    if (webNode && !animated) webNode.scrollLeft = x;
  });
  root = createRoot({
    textComponentTypes: [native.Text],
    createRefValue: node =>
      node.type === ScrollView
        ? { scrollTo, getScrollableNode: () => webNode }
        : undefined
  });
});
afterEach(async () => {
  try {
    await act(async () => root.unmount());
  } finally {
    globalThis.IS_REACT_ACT_ENVIRONMENT = previousActEnvironment;
  }
});

async function render(element: ReactElement) {
  await act(async () => root.render(element));
}

const byText = (text: string) =>
  root.container.queryAll(
    node => node.type === native.Text && node.children.includes(text)
  );
const findScrollView = (container: TestInstance) =>
  container.queryAll(node => node.type === ScrollView)[0];
const getScrollView = () => findScrollView(root.container);
const getScrollProps = (node = getScrollView()) =>
  hostProps<ScrollHostProps>(node);

async function layout(width = 320, height = 180) {
  const [container] = root.container.children;
  await act(async () => {
    hostProps<LayoutHostProps>(container).onLayout({
      nativeEvent: { layout: { width, height } }
    });
  });
}

// Placement happens on a separate tick after layout.
const tickLayout = () =>
  act(async () => new Promise(resolve => setTimeout(resolve, 0)));

async function measure(width?: number) {
  await layout(width);
  await tickLayout();
}

test('renders styled pages and normalizes scroll events at the loop boundary', async () => {
  const ref = React.createRef<CarouselRef>();
  const onAnimateNextPage = mockPageCallback();
  const onPageBeingChanged = mockPageCallback();
  const pageStyle = { backgroundColor: 'red', width: 240, marginHorizontal: 8 };
  await render(
    <Carousel
      ref={ref}
      autoplay={false}
      currentPage={2}
      onAnimateNextPage={onAnimateNextPage}
      onPageBeingChanged={onPageBeingChanged}
      pageInfo
      pageStyle={pageStyle}
    >
      <View>
        <Text>First page</Text>
      </View>
      <View>
        <Text>Second page</Text>
      </View>
      <View>
        <Text>Third page</Text>
      </View>
    </Carousel>
  );

  expect(byText('3 / 3')).toHaveLength(1);
  expect(byText('First page')).toHaveLength(2);
  expect(byText('Second page')).toHaveLength(2);
  expect(byText('Third page')).toHaveLength(1);
  expect(ref.current!.getCurrentPage()).toBe(2);

  const [container] = root.container.children;
  const scrollView = findScrollView(host(container));
  expect(getScrollProps(scrollView)).toMatchObject({
    horizontal: true,
    pagingEnabled: true
  });
  await act(async () => {
    hostProps<LayoutHostProps>(container).onLayout({
      nativeEvent: { layout: { width: 320, height: 180 } }
    });
  });
  await tickLayout();
  expect(scrollView.children).toHaveLength(5);
  for (const slot of scrollView.children) {
    expect(host(slot).type).toBe(native.View);
    expect(flattenStyle(styleOf(slot))).toEqual({
      width: 320,
      height: 180
    });
    const [page] = host(slot).children;
    expect(host(page).type).toBe(native.View);
    expect(flattenStyle(styleOf(page))).toEqual({
      height: 180,
      ...pageStyle
    });
  }

  await act(async () => {
    getScrollProps(scrollView).onScrollBeginDrag!();
    getScrollProps(scrollView).onScroll(scrollEvent(640));
    getScrollProps(scrollView).onScroll(scrollEvent(800));
    getScrollProps(scrollView).onScrollEndDrag!(scrollEvent(800));
    getScrollProps(scrollView).onMomentumScrollBegin!(scrollEvent(800));
  });
  expect(onPageBeingChanged.mock.calls).toEqual([[2], [0]]);

  await act(async () =>
    getScrollProps(scrollView).onMomentumScrollEnd!(scrollEvent(0))
  );
  const [{ x }] = scrollTo.mock.calls.at(-1)!;
  expect(x).toBe(960);
  // Fabric can report completion for the nonanimated loop correction, too.
  await act(async () =>
    getScrollProps(scrollView).onMomentumScrollEnd!(scrollEvent(x))
  );
  expect(onAnimateNextPage.mock.calls).toEqual([[0]]);
  expect(ref.current!.getCurrentPage()).toBe(0);
  expect(byText('1 / 3')).toHaveLength(1);
});

test.each(['handled', 'always', 'never'] as const)(
  'forwards keyboardShouldPersistTaps=%s to the ScrollView',
  async value => {
    await render(
      <Carousel keyboardShouldPersistTaps={value}>
        <Text>First page</Text>
      </Carousel>
    );
    const scrollProps = getScrollProps();
    expect(scrollProps.keyboardShouldPersistTaps).toBe(value);
  }
);

test('leaves keyboardShouldPersistTaps to React Native when omitted', async () => {
  await render(
    <Carousel>
      <Text>First page</Text>
    </Carousel>
  );
  const scrollProps = getScrollProps();
  expect(scrollProps.keyboardShouldPersistTaps).toBeUndefined();
});

const autoplayCarousel = ({
  autoplay = true,
  delay = 100,
  label = 'First page'
} = {}) => (
  <Carousel autoplay={autoplay} delay={delay} isLooped={false} pageInfo>
    <Text>{label}</Text>
    <Text>Second page</Text>
  </Carousel>
);

test('keeps the autoplay deadline when same-count slide content changes', async () => {
  nodeMock.timers.enable({ apis: ['setTimeout'] });
  try {
    await render(autoplayCarousel({ label: 'Original first page' }));
    await act(async () => nodeMock.timers.tick(60));
    await render(autoplayCarousel({ label: 'Updated first page' }));

    expect(byText('Original first page')).toHaveLength(0);
    expect(byText('Updated first page')).toHaveLength(1);
    await act(async () => nodeMock.timers.tick(39));
    expect(byText('1 / 2')).toHaveLength(1);
    await act(async () => nodeMock.timers.tick(1));
    expect(byText('2 / 2')).toHaveLength(1);
  } finally {
    nodeMock.timers.reset();
  }
});

test('starts autoplay when enabled without changing the slide count', async () => {
  nodeMock.timers.enable({ apis: ['setTimeout'] });
  try {
    await render(autoplayCarousel({ autoplay: false }));
    await act(async () => nodeMock.timers.tick(100));
    expect(byText('1 / 2')).toHaveLength(1);

    await render(autoplayCarousel({ autoplay: true }));
    await act(async () => nodeMock.timers.tick(99));
    expect(byText('1 / 2')).toHaveLength(1);
    await act(async () => nodeMock.timers.tick(1));
    expect(byText('2 / 2')).toHaveLength(1);
  } finally {
    nodeMock.timers.reset();
  }
});

test('cancels the autoplay deadline when disabled during a same-count content update', async () => {
  nodeMock.timers.enable({ apis: ['setTimeout'] });
  try {
    await render(autoplayCarousel());
    await act(async () => nodeMock.timers.tick(60));
    await render(
      autoplayCarousel({ autoplay: false, label: 'Updated first page' })
    );

    expect(byText('Updated first page')).toHaveLength(1);
    await act(async () => nodeMock.timers.tick(100));
    expect(byText('1 / 2')).toHaveLength(1);
  } finally {
    nodeMock.timers.reset();
  }
});

test('re-arms autoplay when the delay changes without changing the slide count', async () => {
  nodeMock.timers.enable({ apis: ['setTimeout'] });
  try {
    await render(autoplayCarousel());
    await act(async () => nodeMock.timers.tick(60));
    await render(autoplayCarousel({ delay: 200 }));

    await act(async () => nodeMock.timers.tick(199));
    expect(byText('1 / 2')).toHaveLength(1);
    await act(async () => nodeMock.timers.tick(1));
    expect(byText('2 / 2')).toHaveLength(1);
  } finally {
    nodeMock.timers.reset();
  }
});

test('places a single looped slide at offset zero on layout and momentum end', async () => {
  await render(
    <Carousel autoplay={false}>
      <Text>Only page</Text>
    </Carousel>
  );
  await measure();
  expect(getScrollView().children).toHaveLength(1);
  expect(scrollTo.mock.calls).toEqual([[{ x: 0, y: 0, animated: false }]]);

  scrollTo.mockClear();
  await act(async () => getScrollProps().onMomentumScrollEnd!(scrollEvent(0)));
  expect(scrollTo).not.toHaveBeenCalled();
  await act(async () => getScrollProps().onMomentumScrollEnd!(scrollEvent(20)));
  expect(scrollTo.mock.calls).toEqual([[{ x: 0, y: 0, animated: false }]]);
});

test('repositions the page-zero clone and rearms autoplay when slides are added', async () => {
  const ref = React.createRef<CarouselRef>();
  const onAnimateNextPage = mockPageCallback();
  const carousel = (count: number) => (
    <Carousel ref={ref} delay={100} onAnimateNextPage={onAnimateNextPage}>
      {Array.from({ length: count }, (_, i) => (
        <Text key={i}>{i}</Text>
      ))}
    </Carousel>
  );
  nodeMock.timers.enable({ apis: ['setTimeout'] });
  try {
    await render(carousel(3));
    await layout();
    await act(async () => nodeMock.timers.tick(60));
    expect(scrollTo.mock.calls).toEqual([[{ x: 960, y: 0, animated: false }]]);

    scrollTo.mockClear();
    await render(carousel(4));
    expect(scrollTo).not.toHaveBeenCalled();
    await act(async () => nodeMock.timers.tick(0));
    expect(scrollTo.mock.calls).toEqual([[{ x: 1280, y: 0, animated: false }]]);
    expect(ref.current!.getCurrentPage()).toBe(0);
    expect(onAnimateNextPage).not.toHaveBeenCalled();

    await act(async () => nodeMock.timers.tick(40));
    const [[{ x }]] = scrollTo.mock.calls;
    await act(async () => {
      getScrollProps().onMomentumScrollEnd!(scrollEvent(x));
      getScrollProps().onMomentumScrollEnd!(scrollEvent(x));
    });
    expect(onAnimateNextPage).not.toHaveBeenCalled();
    expect(scrollTo).toHaveBeenCalledTimes(1);

    await act(async () => nodeMock.timers.tick(59));
    expect(ref.current!.getCurrentPage()).toBe(0);
    await act(async () => nodeMock.timers.tick(1));
    expect(ref.current!.getCurrentPage()).toBe(1);
    expect(onAnimateNextPage.mock.calls).toEqual([[1]]);
  } finally {
    nodeMock.timers.reset();
  }
});

test('notifies once and rearms autoplay after a drag back to the same aligned page', async () => {
  const ref = React.createRef<CarouselRef>();
  const onAnimateNextPage = mockPageCallback();
  nodeMock.timers.enable({ apis: ['setTimeout'] });
  try {
    await render(
      <Carousel ref={ref} delay={100} onAnimateNextPage={onAnimateNextPage}>
        <Text>First page</Text>
        <Text>Second page</Text>
      </Carousel>
    );
    await layout();
    await act(async () => nodeMock.timers.tick(60));
    const [[{ x }]] = scrollTo.mock.calls;
    expect(x).toBe(640);
    // Layout did not produce an event. The next completion belongs to a drag.
    await act(async () => getScrollProps().onScrollBeginDrag!());
    await act(async () => nodeMock.timers.tick(100));
    expect(ref.current!.getCurrentPage()).toBe(0);
    await act(async () => getScrollProps().onScrollEndDrag!(scrollEvent(x)));
    await act(async () =>
      getScrollProps().onMomentumScrollEnd!(scrollEvent(x))
    );
    expect(onAnimateNextPage.mock.calls).toEqual([[0]]);

    await act(async () => nodeMock.timers.tick(60));
    await act(async () =>
      getScrollProps().onMomentumScrollEnd!(scrollEvent(x))
    );
    expect(onAnimateNextPage.mock.calls).toEqual([[0]]);

    await act(async () => nodeMock.timers.tick(39));
    expect(ref.current!.getCurrentPage()).toBe(0);
    await act(async () => nodeMock.timers.tick(1));
    expect(ref.current!.getCurrentPage()).toBe(1);
    expect(onAnimateNextPage.mock.calls).toEqual([[0], [1]]);
  } finally {
    nodeMock.timers.reset();
  }
});

type TimedCarouselProps = CarouselProps & {
  count?: number;
  ref?: Ref<CarouselRef>;
};

const timedCarousel = ({
  delay = 100,
  count = 3,
  currentPage = 0,
  isLooped = false,
  swipe,
  onAnimateNextPage,
  onPageBeingChanged,
  ref
}: TimedCarouselProps = {}) => (
  <Carousel
    ref={ref}
    delay={delay}
    currentPage={currentPage}
    isLooped={isLooped}
    swipe={swipe}
    onAnimateNextPage={onAnimateNextPage}
    onPageBeingChanged={onPageBeingChanged}
  >
    {Array.from({ length: count }, (_, i) => (
      <Text key={i}>{i}</Text>
    ))}
  </Carousel>
);
const tick = (ms: number) => act(async () => nodeMock.timers.tick(ms));
const releaseDrag = (x: number) => {
  const event = scrollEvent(x);
  event.nativeEvent.velocity = { x: 0, y: 0 };
  return act(async () => getScrollProps().onScrollEndDrag!(event));
};
const settle = (x: number) =>
  act(async () => getScrollProps().onMomentumScrollEnd!(scrollEvent(x)));

const beginDrag = () => act(async () => getScrollProps().onScrollBeginDrag!());
const beginMomentum = (x: number) =>
  act(async () => getScrollProps().onMomentumScrollBegin!(scrollEvent(x)));

test('web scroll without drag or momentum events restarts autoplay from the settled page', async () => {
  const ref = React.createRef<CarouselRef>();
  const onAnimateNextPage = mockPageCallback();
  native.Platform.OS = 'web';
  nodeMock.timers.enable({ apis: ['setTimeout'] });
  try {
    await render(
      timedCarousel({
        delay: 400,
        currentPage: 1,
        isLooped: true,
        onAnimateNextPage,
        ref
      })
    );
    await layout();
    await tick(1);
    const scroll = (x: number) =>
      act(async () => getScrollProps().onScroll(scrollEvent(x)));
    await scroll(320); // Initial placement of slide 2.
    await tick(389);
    await scroll(240);
    await tick(90); // The original autoplay deadline passes mid-scroll.
    await scroll(100);
    await tick(90);
    expect(ref.current!.getCurrentPage()).toBe(1);
    expect(onAnimateNextPage.mock.calls).toEqual([]);

    await scroll(0);
    await tick(150);
    expect(ref.current!.getCurrentPage()).toBe(0);
    expect(scrollTo.mock.calls.at(-1)).toEqual([
      { x: 960, y: 0, animated: false }
    ]);
    await scroll(960); // Browser feedback from the instant loop correction.
    await tick(399);
    expect(ref.current!.getCurrentPage()).toBe(0);
    await tick(1);
    expect(ref.current!.getCurrentPage()).toBe(1);
    expect(onAnimateNextPage.mock.calls).toEqual([[0], [1]]);
  } finally {
    nodeMock.timers.reset();
    native.Platform.OS = 'ios';
  }
});

async function setupWebLoop(
  currentPage = 1,
  carouselProps: TimedCarouselProps = {}
) {
  const ref = React.createRef<CarouselRef>();
  const changed = mockPageCallback();
  const predicted = mockPageCallback();
  const node = {
    scrollLeft: 0,
    scrollWidth: 1280,
    clientWidth: 320,
    scroll: mock(({ left }: WebScrollCommand) => {
      node.scrollLeft = left;
    })
  };
  webNode = node;
  const update = (props?: TimedCarouselProps) =>
    render(
      timedCarousel({
        count: 2,
        delay: 400,
        currentPage,
        ref,
        isLooped: true,
        onAnimateNextPage: changed,
        onPageBeingChanged: predicted,
        ...carouselProps,
        ...props
      })
    );
  await update();
  await layout();
  await tick(1);
  const props = () => getScrollProps();
  const scroll = (x = node.scrollLeft) =>
    act(async () => {
      node.scrollLeft = x;
      props().onScroll(scrollEvent(x));
    });
  const wheel = (event: number | WheelSample, movedTo?: number) =>
    act(async () => {
      // Chromium can apply the delta before delivering a wheel listener.
      if (movedTo !== undefined) node.scrollLeft = movedTo;
      props().onWheel!(typeof event === 'number' ? { deltaX: event } : event);
    });
  const page = () => ref.current!.getCurrentPage();
  await scroll();
  predicted.mockClear();
  return { changed, node, page, predicted, props, ref, scroll, update, wheel };
}

const testWebLoop = (
  name: string,
  check: (setup: typeof setupWebLoop) => Promise<void>
) => {
  test(name, async () => {
    native.Platform.OS = 'web';
    nodeMock.timers.enable({ apis: ['Date', 'setTimeout'] });
    try {
      await check(setupWebLoop);
    } finally {
      nodeMock.timers.reset();
      native.Platform.OS = 'ios';
    }
  });
};

for (const start of [0, 1]) {
  const delta = start === 1 ? 734 : -734;
  const wall = start === 1 ? 960 : 0;
  const inner = start === 1 ? 320 : 640;
  testWebLoop(
    `rebases isolated wheel overshoot from page ${start} without an early commit`,
    async setup => {
      const { node, changed, page, predicted, scroll, wheel } =
        await setup(start);
      await tick(389);
      await wheel(delta, wall);
      await scroll(wall);
      expect(node.scroll.mock.calls).toEqual([
        [{ left: inner, behavior: 'instant' }]
      ]);
      const predictions = predicted.mock.calls.slice();
      await scroll(); // Duplicate feedback from the instant rebase.
      expect(predicted.mock.calls).toEqual(predictions);
      await tick(149);
      expect(page()).toBe(start);
      expect(changed.mock.calls).toEqual([]);
      await tick(1);
      expect(page()).toBe(1 - start);
      expect(changed.mock.calls).toEqual([[1 - start]]);
      await scroll(); // Feedback from the canonical settle.
      await tick(399);
      expect(page()).toBe(1 - start);
      await tick(1);
      expect(changed.mock.calls).toEqual([[1 - start], [start]]);
    }
  );

  testWebLoop(
    `rolling packets pass the wall repeatedly without forcing a page change (${start})`,
    async setup => {
      const { changed, node, page, predicted, scroll, wheel } =
        await setup(start);
      const direction = Math.sign(delta);
      for (let cycle = 0; cycle < 3; cycle += 1) {
        for (const distance of [300, 600, 640]) {
          await wheel(300 * direction);
          await scroll(inner + direction * distance);
          await tick(30);
        }
        expect(node.scrollLeft).toBe(inner);
        expect(page()).toBe(start);
      }
      expect(node.scroll.mock.calls).toHaveLength(3);
      expect(predicted.mock.calls.flat()).toEqual([
        1 - start,
        start,
        1 - start,
        start,
        1 - start,
        start
      ]);
      await tick(150);
      expect(page()).toBe(start);
      expect(changed.mock.calls).toEqual([]);
    }
  );
}

testWebLoop(
  'rebases at a fractional right edge before wheel input goes quiet',
  async setup => {
    const { changed, node, page, scroll, wheel } = await setup();
    await wheel(300);
    await scroll(620);
    await tick(30);
    await wheel(400);
    await scroll(959.125); // The DOM widths report an edge of 960.
    expect(node.scroll.mock.calls).toEqual([
      [{ left: 320, behavior: 'instant' }]
    ]);
    expect(page()).toBe(1);
    expect(changed.mock.calls).toEqual([]);
  }
);

for (const laterOffset of [320, 319, 321]) {
  testWebLoop(
    `does not force a skipped neighbor after a later wheel packet (${laterOffset})`,
    async setup => {
      const { changed, page, scroll, wheel } = await setup();
      await wheel(734);
      await scroll(960);
      await tick(100);
      await wheel(-1);
      if (laterOffset !== 320) await scroll(laterOffset);
      await tick(100);
      expect(scrollTo.mock.calls).toEqual([
        [{ x: 320, y: 0, animated: false }]
      ]);
      await tick(50);
      expect(page()).toBe(1);
      expect(changed.mock.calls).toEqual([]);
    }
  );
}

testWebLoop(
  'does not force a skipped neighbor after post-rebase movement alone',
  async setup => {
    const { changed, scroll, wheel } = await setup();
    await wheel(734);
    await scroll(960);
    await scroll(319);
    await tick(150);
    expect(changed.mock.calls).toEqual([]);
  }
);

testWebLoop(
  'uses the physical edge and live quiet offset, not a width estimate or a stale event',
  async setup => {
    const { node, changed, scroll, wheel } = await setup();
    node.scrollWidth = 1282;
    await wheel(400);
    await scroll(960);
    expect(node.scroll).not.toHaveBeenCalled();
    await wheel(40);
    await scroll(962);
    expect(node.scroll.mock.calls).toEqual([
      [{ left: 322, behavior: 'instant' }]
    ]);
    node.scrollLeft = 640;
    await tick(150);
    expect(changed.mock.calls).toEqual([[0]]);
  }
);

testWebLoop(
  'touch can pass the wall and reverse without settling until release',
  async setup => {
    const { node, changed, page, props, scroll } = await setup();
    await act(async () =>
      props().onTouchStart!({
        nativeEvent: { touches: [{ clientX: 250, clientY: 40 }] }
      })
    );
    await act(async () =>
      props().onTouchMove!({
        nativeEvent: { touches: [{ clientX: 100, clientY: 40 }] }
      })
    );
    await scroll(960);
    expect(node.scrollLeft).toBe(320);
    await scroll(540);
    await scroll(510);
    await tick(500);
    expect(page()).toBe(1);
    expect(changed.mock.calls).toEqual([]);
    await act(async () =>
      props().onTouchEnd!({ nativeEvent: { touches: [] } })
    );
    await tick(150);
    expect(changed.mock.calls).toEqual([[0]]);
  }
);

const ignoredWheelSamples: [name: string, event: WheelSample][] = [
  ['vertical', { deltaY: 12 }],
  ['mostly vertical', { deltaX: 1, deltaY: 12 }],
  ['zoom', { deltaX: 12, ctrlKey: true }],
  ['canceled', { deltaX: 12, defaultPrevented: true }],
  [
    'nested',
    {
      deltaX: 12,
      target: {
        scrollWidth: 500,
        clientWidth: 250,
        style: { overflowX: 'auto' }
      }
    }
  ]
];
for (const [name, event] of ignoredWheelSamples) {
  testWebLoop(
    `does not restart quiet time for ${name} wheel input`,
    async setup => {
      const { node, changed, scroll, wheel } = await setup();
      await wheel(734);
      await scroll(960);
      await tick(100);
      if (event.target) event.target.parentElement = node;
      await wheel(event);
      await tick(50);
      expect(changed.mock.calls).toEqual([[0]]);
    }
  );
}

testWebLoop(
  'pure programmatic movement cannot rebase an outer slot',
  async setup => {
    const { changed, node, ref, scroll } = await setup();
    await act(async () => ref.current!.animateToPage(0));
    await scroll(0);
    expect(node.scroll).not.toHaveBeenCalled();
    await tick(150);
    expect(changed.mock.calls).toEqual([[0]]);
    expect(node.scrollLeft).toBe(640);
  }
);

testWebLoop(
  'waits for movement beyond the Add Page command before claiming a wheel burst',
  async setup => {
    const { node, changed, page, ref, scroll, update, wheel } = await setup(0, {
      count: 1
    });
    await update({ count: 2 });
    await tick(1);
    await act(async () => ref.current!.animateToPage(1));
    await wheel(734);
    await scroll(0); // Echo of the opening instant jump, not wheel motion.
    await scroll(120); // Still inside the smooth command's trajectory.
    expect(node.scroll).not.toHaveBeenCalled();
    await wheel(734, 960);
    await scroll(960);
    expect(node.scroll.mock.calls).toEqual([
      [{ left: 320, behavior: 'instant' }]
    ]);
    await wheel(260, 640);
    await scroll(640);
    await tick(149);
    expect(page()).toBe(1);
    await tick(1);
    expect(changed.mock.calls).toEqual([[1], [0]]);
  }
);

testWebLoop(
  'keeps isolated overshoot compatibility once Add Page is visibly aligned',
  async setup => {
    const { node, changed, ref, scroll, update, wheel } = await setup(0, {
      count: 1
    });
    await update({ count: 2 });
    await tick(1);
    await act(async () => ref.current!.animateToPage(1));
    await scroll(320); // Smooth target is reached, but its quiet timer is still pending.
    await tick(40);
    await wheel(734, 960);
    await scroll(960);
    expect(node.scrollLeft).toBe(320);
    await tick(150);
    expect(changed.mock.calls).toEqual([[1], [0]]);
  }
);

testWebLoop('a single exact cycle keeps its starting page', async setup => {
  const { node, changed, scroll, wheel } = await setup();
  await wheel(640, 960);
  await scroll(960);
  expect(node.scrollLeft).toBe(320);
  await tick(150);
  expect(changed).not.toHaveBeenCalled();
});

testWebLoop(
  'an ancestor canceling a wheel cannot claim its scroll sample',
  async setup => {
    const { changed, node, props, scroll } = await setup();
    await act(async () => {
      const event = { deltaX: 734, defaultPrevented: false };
      props().onWheel!(event);
      event.defaultPrevented = true;
    });
    await scroll(960);
    expect(node.scroll).not.toHaveBeenCalled();
    await tick(150);
    expect(changed).not.toHaveBeenCalled();
  }
);

for (const options of [{ isLooped: false }, { swipe: false }, { count: 3 }]) {
  testWebLoop(
    `does not register the wall behavior for ${JSON.stringify(options)}`,
    async setup => {
      const { node, props, scroll } = await setup(1, options);
      expect(props().onWheel).toBeUndefined();
      expect(props().onTouchMove).toBeUndefined();
      await scroll(960);
      expect(node.scroll).not.toHaveBeenCalled();
    }
  );
}

testWebLoop(
  'real opposite wheel motion claims an in-flight animation',
  async setup => {
    const { changed, node, page, ref, scroll, wheel } = await setup();
    await act(async () => ref.current!.animateToPage(0));
    await scroll(400);
    await wheel(-600);
    await scroll(0);
    expect(node.scroll.mock.calls).toEqual([
      [{ left: 640, behavior: 'instant' }]
    ]);
    await wheel(-220);
    await scroll(320);
    await tick(150);
    expect(page()).toBe(1);
    expect(changed.mock.calls).toEqual([[0], [1]]);
  }
);

test('web touch scrolling does not settle or autoplay while the finger is held', async () => {
  const ref = React.createRef<CarouselRef>();
  native.Platform.OS = 'web';
  nodeMock.timers.enable({ apis: ['setTimeout'] });
  try {
    await render(timedCarousel({ delay: 400, currentPage: 1, ref }));
    await layout();
    await tick(390);
    const props = getScrollProps();
    await act(async () => {
      props.onTouchStart!();
      props.onScroll(scrollEvent(100));
    });
    await tick(500);
    expect(ref.current!.getCurrentPage()).toBe(1);
    await act(async () =>
      props.onTouchCancel!({ nativeEvent: { touches: [] } })
    );
    await act(async () => props.onScroll(scrollEvent(0)));
    await tick(150);
    expect(ref.current!.getCurrentPage()).toBe(0);
    await tick(400);
    expect(ref.current!.getCurrentPage()).toBe(1);
  } finally {
    nodeMock.timers.reset();
    native.Platform.OS = 'ios';
  }
});

test('web scroll can settle away from an interrupted animated target', async () => {
  const ref = React.createRef<CarouselRef>();
  const onAnimateNextPage = mockPageCallback();
  native.Platform.OS = 'web';
  nodeMock.timers.enable({ apis: ['setTimeout'] });
  try {
    await render(timedCarousel({ delay: 400, onAnimateNextPage, ref }));
    await layout();
    await tick(1);
    await tick(399);
    expect(ref.current!.getCurrentPage()).toBe(1);
    expect(scrollTo.mock.calls.at(-1)).toEqual([
      { x: 320, y: 0, animated: true }
    ]);
    const { onScroll } = getScrollProps();
    await act(async () => onScroll(scrollEvent(100)));
    await tick(80);
    await act(async () => onScroll(scrollEvent(0)));
    await tick(150);
    expect(onAnimateNextPage.mock.calls).toEqual([[1], [0]]);
  } finally {
    nodeMock.timers.reset();
    native.Platform.OS = 'ios';
  }
});

const setReduceMotion = (enabled: boolean) =>
  act(async () => reduceMotionChanged(enabled));
const deferReduceMotionRead = () => {
  const { promise, resolve } = Promise.withResolvers<boolean>();
  AccessibilityInfo.isReduceMotionEnabled.mockReturnValue(promise);
  return resolve;
};

test.each(['ios', 'android'])(
  'honors initial Reduce Motion for autoplay, layout and controls on %s',
  async platform => {
    native.Platform.OS = platform;
    const resolvePreference = deferReduceMotionRead();
    const ref = React.createRef<CarouselRef>();
    const onAnimateNextPage = mockPageCallback();
    nodeMock.timers.enable({ apis: ['setTimeout'] });
    try {
      await render(
        <Carousel
          ref={ref}
          bullets
          arrows
          delay={100}
          onAnimateNextPage={onAnimateNextPage}
        >
          <Text>First page</Text>
          <Text>Second page</Text>
          <Text>Third page</Text>
        </Carousel>
      );
      expect(AccessibilityInfo.isReduceMotionEnabled).toHaveBeenCalledTimes(1);
      expect(AccessibilityInfo.addEventListener.mock.calls).toEqual([
        ['reduceMotionChanged', expect.any(Function)]
      ]);
      await layout();
      await tick(100);
      expect(scrollTo.mock.calls).toEqual([
        [{ x: 960, y: 0, animated: false }]
      ]);
      expect(onAnimateNextPage).not.toHaveBeenCalled();
      await act(async () => resolvePreference(true));
      await tick(200);
      expect(onAnimateNextPage).not.toHaveBeenCalled();
      scrollTo.mockClear();

      const [, next] = root.container.queryAll(
        node => node.type === native.TouchableOpacity
      );
      const [first] = root.container.queryAll(
        node => node.type === native.TouchableWithoutFeedback
      );
      await act(async () => buttonProps(next).onPress());
      await act(async () => ref.current!.animateToPage(2));
      await act(async () => buttonProps(first).onPress());
      expect(scrollTo.mock.calls).toEqual([
        [{ x: 320, y: 0, animated: false }],
        [{ x: 640, y: 0, animated: false }],
        [{ x: 960, y: 0, animated: false }]
      ]);
      await settle(640);
      await settle(960);
      await tick(200);
      expect(ref.current!.getCurrentPage()).toBe(0);
      expect(onAnimateNextPage.mock.calls).toEqual([[1], [2], [0]]);
      expect(scrollTo).toHaveBeenCalledTimes(3);

      await beginDrag();
      await releaseDrag(640);
      await settle(640);
      expect(ref.current!.getCurrentPage()).toBe(2);
      expect(onAnimateNextPage.mock.calls).toEqual([[1], [2], [0], [2]]);
    } finally {
      nodeMock.timers.reset();
      native.Platform.OS = 'ios';
    }
  }
);

test('gives a live Reduce Motion event priority over a late initial read', async () => {
  const resolvePreference = deferReduceMotionRead();
  nodeMock.timers.enable({ apis: ['setTimeout'] });
  try {
    await render(autoplayCarousel());
    await setReduceMotion(true);
    await act(async () => resolvePreference(false));
    await tick(200);
    expect(byText('1 / 2')).toHaveLength(1);
  } finally {
    nodeMock.timers.reset();
  }
});

test('cancels autoplay on enable and starts a fresh delay on disable, unless dragging', async () => {
  const onAnimateNextPage = mockPageCallback();
  nodeMock.timers.enable({ apis: ['setTimeout'] });
  try {
    await render(timedCarousel({ onAnimateNextPage }));
    await layout();
    await tick(60);
    await setReduceMotion(true);
    await tick(200);
    expect(onAnimateNextPage).not.toHaveBeenCalled();

    await beginDrag();
    await setReduceMotion(false);
    await tick(200);
    expect(onAnimateNextPage).not.toHaveBeenCalled();
    await releaseDrag(0);
    await settle(0);
    await tick(99);
    await setReduceMotion(false);
    expect(onAnimateNextPage.mock.calls).toEqual([[0]]);
    await tick(1);
    expect(onAnimateNextPage.mock.calls).toEqual([[0], [1]]);
    expect(scrollTo.mock.calls.at(-1)).toEqual([
      { x: 320, y: 0, animated: true }
    ]);
  } finally {
    nodeMock.timers.reset();
  }
});

test('places the selected target if Reduce Motion is enabled during animation', async () => {
  const ref = React.createRef<CarouselRef>();
  const onAnimateNextPage = mockPageCallback();
  await render(timedCarousel({ ref, autoplay: false, onAnimateNextPage }));
  await measure();
  await act(async () => ref.current!.animateToPage(1));
  expect(scrollTo.mock.calls.at(-1)).toEqual([
    { x: 320, y: 0, animated: true }
  ]);
  await setReduceMotion(true);
  expect(scrollTo.mock.calls.at(-1)).toEqual([
    { x: 320, y: 0, animated: false }
  ]);
  await setReduceMotion(false);
  // Even after the preference changes again, a late completion must not roll back.
  await settle(0);
  expect(ref.current!.getCurrentPage()).toBe(1);
  expect(onAnimateNextPage.mock.calls).toEqual([[1]]);
});

test('falls back to normal autoplay if the native Reduce Motion query rejects', async () => {
  AccessibilityInfo.isReduceMotionEnabled.mockRejectedValue(
    new Error('Unavailable')
  );
  nodeMock.timers.enable({ apis: ['setTimeout'] });
  try {
    await render(autoplayCarousel());
    await tick(100);
    expect(byText('2 / 2')).toHaveLength(1);
  } finally {
    nodeMock.timers.reset();
  }
});

test('removes its Reduce Motion listener and ignores late native work on unmount', async () => {
  const resolvePreference = deferReduceMotionRead();
  const ref = React.createRef<CarouselRef>();
  await render(timedCarousel({ ref }));
  const carousel = ref.current!;
  await render(<View />);
  expect(removeReduceMotionSubscription).toHaveBeenCalledTimes(1);
  await act(async () => resolvePreference(false));
  await setReduceMotion(true);
  expect(carousel.reduceMotion).toBeUndefined();
  expect(carousel.timer).toBeUndefined();
});

test('ignores a loop pre-jump echo and a superseded animated destination', async () => {
  const ref = React.createRef<CarouselRef>();
  const onAnimateNextPage = mockPageCallback();
  nodeMock.timers.enable({ apis: ['setTimeout'] });
  try {
    await render(
      <Carousel ref={ref} delay={100} onAnimateNextPage={onAnimateNextPage}>
        <Text>First page</Text>
        <Text>Second page</Text>
        <Text>Third page</Text>
      </Carousel>
    );
    await layout();
    await tick(0);
    scrollTo.mockClear();
    await act(async () => ref.current!.animateToPage(1));
    expect(scrollTo.mock.calls).toEqual([
      [{ x: 0, y: 0, animated: false }],
      [{ x: 320, y: 0, animated: true }]
    ]);
    await settle(0);
    expect(ref.current!.getCurrentPage()).toBe(1);
    expect(scrollTo).toHaveBeenCalledTimes(2);
    expect(onAnimateNextPage.mock.calls).toEqual([[1]]);

    await act(async () => ref.current!.animateToPage(2));
    expect(scrollTo.mock.calls.slice(-2)).toEqual([
      [{ x: 960, y: 0, animated: false }], // Only page 0 is visible so far.
      [{ x: 640, y: 0, animated: true }]
    ]);
    await tick(30);
    await settle(320);
    expect(ref.current!.getCurrentPage()).toBe(2);
    expect(scrollTo).toHaveBeenCalledTimes(4);
    await tick(30);
    await settle(640 + 1 / 3);
    await tick(30);
    await settle(320);
    expect(ref.current!.getCurrentPage()).toBe(2);
    expect(scrollTo).toHaveBeenCalledTimes(4);
    await tick(69);
    expect(onAnimateNextPage.mock.calls).toEqual([[1], [2]]);
    await tick(1);
    expect(onAnimateNextPage.mock.calls).toEqual([[1], [2], [0]]);
  } finally {
    nodeMock.timers.reset();
  }
});

test('ignores a superseded animation completion after resize placement', async () => {
  const ref = React.createRef<CarouselRef>();
  const onAnimateNextPage = mockPageCallback();
  await render(
    <Carousel ref={ref} autoplay={false} onAnimateNextPage={onAnimateNextPage}>
      <Text>First page</Text>
      <Text>Second page</Text>
      <Text>Third page</Text>
    </Carousel>
  );
  await measure(100);
  scrollTo.mockClear();
  await act(async () => ref.current!.animateToPage(2));
  await measure(200);
  expect(scrollTo.mock.calls).toEqual([
    [{ x: 200, y: 0, animated: true }],
    [{ x: 400, y: 0, animated: false }]
  ]);
  await settle(400);
  await settle(200);
  expect(ref.current!.getCurrentPage()).toBe(2);
  expect(onAnimateNextPage.mock.calls).toEqual([[2]]);
  expect(scrollTo).toHaveBeenCalledTimes(2);
});

test('settles a release at zero without momentum and uses the latest autoplay delay', async () => {
  const onAnimateNextPage = mockPageCallback();
  const ref = React.createRef<CarouselRef>();
  nodeMock.timers.enable({ apis: ['setTimeout'] });
  try {
    await render(timedCarousel({ ref, onAnimateNextPage }));
    await layout();
    await tick(0);
    await beginDrag();
    await releaseDrag(0);
    await render(timedCarousel({ ref, onAnimateNextPage, delay: 200 }));
    expect(onAnimateNextPage).not.toHaveBeenCalled();
    await tick(60);
    expect(onAnimateNextPage.mock.calls).toEqual([[0]]);
    await settle(0);
    await tick(199);
    expect(ref.current!.getCurrentPage()).toBe(0);
    await tick(1);
    expect(onAnimateNextPage.mock.calls).toEqual([[0], [1]]);
  } finally {
    nodeMock.timers.reset();
  }
});

test('settles the latest release offset and ignores late momentum from that drag', async () => {
  const ref = React.createRef<CarouselRef>();
  const onAnimateNextPage = mockPageCallback();
  nodeMock.timers.enable({ apis: ['setTimeout'] });
  try {
    await render(timedCarousel({ ref, onAnimateNextPage }));
    await layout();
    await tick(0);
    scrollTo.mockClear();
    await beginDrag();
    await releaseDrag(155);
    await act(async () => getScrollProps().onScroll(scrollEvent(290)));
    await tick(60);
    expect(onAnimateNextPage.mock.calls).toEqual([[1]]);
    expect(scrollTo.mock.calls).toEqual([[{ x: 320, y: 0, animated: false }]]);

    await tick(60);
    await settle(290);
    await settle(320);
    await beginMomentum(290);
    await settle(640);
    expect(ref.current!.getCurrentPage()).toBe(1);
    expect(scrollTo).toHaveBeenCalledTimes(1);
    await tick(39);
    expect(onAnimateNextPage.mock.calls).toEqual([[1]]);
    await tick(1);
    expect(onAnimateNextPage.mock.calls).toEqual([[1], [2]]);
    await settle(640);

    await beginDrag();
    await releaseDrag(0);
    await settle(0);
    expect(ref.current!.getCurrentPage()).toBe(0);
    await act(async () => ref.current!.animateToPage(1));
    await settle(320);
    expect(ref.current!.getCurrentPage()).toBe(1);
    expect(onAnimateNextPage.mock.calls).toEqual([[1], [2], [0], [1]]);
  } finally {
    nodeMock.timers.reset();
  }
});

test('waits for native paging after release even with zero velocity and equal offsets', async () => {
  const onAnimateNextPage = mockPageCallback();
  nodeMock.timers.enable({ apis: ['setTimeout'] });
  try {
    await render(timedCarousel({ onAnimateNextPage }));
    await layout();
    await tick(0);
    scrollTo.mockClear();
    await beginDrag();
    const event = scrollEvent(155);
    event.nativeEvent.velocity = { x: 0, y: 0 };
    event.nativeEvent.targetContentOffset = { x: 320, y: 0 };
    await act(async () => {
      getScrollProps().onScroll(event);
      getScrollProps().onScrollEndDrag!(event);
    });
    await beginMomentum(155);
    await tick(200);
    expect(onAnimateNextPage).not.toHaveBeenCalled();
    expect(scrollTo).not.toHaveBeenCalled();
    await settle(320);
    expect(onAnimateNextPage.mock.calls).toEqual([[1]]);
    await tick(99);
    expect(scrollTo).not.toHaveBeenCalled();
    await tick(1);
    expect(onAnimateNextPage.mock.calls).toEqual([[1], [2]]);
  } finally {
    nodeMock.timers.reset();
  }
});

test('a newer drag or command cancels deferred release settlement', async () => {
  const onAnimateNextPage = mockPageCallback();
  const ref = React.createRef<CarouselRef>();
  nodeMock.timers.enable({ apis: ['setTimeout'] });
  try {
    await render(timedCarousel({ ref, onAnimateNextPage }));
    await layout();
    await tick(0);
    scrollTo.mockClear();
    await beginDrag();
    await releaseDrag(270);
    await beginDrag();
    await tick(60);
    expect(scrollTo).not.toHaveBeenCalled();
    expect(onAnimateNextPage).not.toHaveBeenCalled();

    await releaseDrag(270);
    await act(async () => ref.current!.animateToPage(2));
    await tick(60);
    await settle(270);
    expect(onAnimateNextPage.mock.calls).toEqual([[2]]);
    expect(scrollTo.mock.calls).toEqual([[{ x: 640, y: 0, animated: true }]]);
  } finally {
    nodeMock.timers.reset();
  }
});

test('ignores a nonfinite release offset and cancels pending release on unmount', async () => {
  const onAnimateNextPage = mockPageCallback();
  nodeMock.timers.enable({ apis: ['setTimeout'] });
  try {
    await render(timedCarousel({ onAnimateNextPage }));
    await layout();
    await tick(0);
    scrollTo.mockClear();
    await beginDrag();
    await releaseDrag(NaN);
    await tick(60);
    expect(onAnimateNextPage).not.toHaveBeenCalled();
    expect(scrollTo).not.toHaveBeenCalled();
    await beginMomentum(260);
    await settle(320);
    expect(onAnimateNextPage.mock.calls).toEqual([[1]]);
    await beginDrag();
    await releaseDrag(640);
    await act(async () => root.unmount());
    await tick(200);
    expect(onAnimateNextPage.mock.calls).toEqual([[1]]);
    expect(scrollTo).not.toHaveBeenCalled();
  } finally {
    nodeMock.timers.reset();
  }
});

test.each([320, 315])(
  'an older scroll completion at x=%i cannot scroll or restart autoplay during a newer drag',
  async offset => {
    const onAnimateNextPage = mockPageCallback();
    nodeMock.timers.enable({ apis: ['setTimeout'] });
    try {
      await render(timedCarousel({ onAnimateNextPage }));
      await layout();
      await tick(0);
      scrollTo.mockClear();
      const { onMomentumScrollEnd, onScrollBeginDrag } = getScrollProps();
      await act(async () => {
        onMomentumScrollEnd!(scrollEvent(offset));
        onScrollBeginDrag!();
      });
      expect(onAnimateNextPage.mock.calls).toEqual([[1]]);
      expect(scrollTo).not.toHaveBeenCalled();

      await tick(100);
      expect(scrollTo).not.toHaveBeenCalled();
      await releaseDrag(320);
      await settle(320);
      await settle(320);
      expect(onAnimateNextPage.mock.calls).toEqual([[1], [1]]);
      await tick(99);
      expect(scrollTo).not.toHaveBeenCalled();
      await tick(1);
      expect(onAnimateNextPage.mock.calls).toEqual([[1], [1], [2]]);
    } finally {
      nodeMock.timers.reset();
    }
  }
);

test('changing delay during a same-page drag waits for the gesture to settle', async () => {
  const onAnimateNextPage = mockPageCallback();
  nodeMock.timers.enable({ apis: ['setTimeout'] });
  try {
    await render(timedCarousel({ onAnimateNextPage }));
    await layout();
    await tick(0);
    await act(async () => getScrollProps().onScrollBeginDrag!());
    await render(timedCarousel({ onAnimateNextPage, delay: 200 }));
    await tick(200);
    expect(onAnimateNextPage).not.toHaveBeenCalled();

    await releaseDrag(0);
    await settle(0);
    await settle(0);
    expect(onAnimateNextPage.mock.calls).toEqual([[0]]);
    await tick(199);
    expect(onAnimateNextPage.mock.calls).toEqual([[0]]);
    await tick(1);
    expect(onAnimateNextPage.mock.calls).toEqual([[0], [1]]);
  } finally {
    nodeMock.timers.reset();
  }
});

test('ignores a cancelled Android animation completion while the next drag is held', async () => {
  const ref = React.createRef<CarouselRef>();
  const onAnimateNextPage = mockPageCallback();
  native.Platform.OS = 'android';
  nodeMock.timers.enable({ apis: ['setTimeout'] });
  try {
    await render(timedCarousel({ ref, onAnimateNextPage }));
    await layout();
    await tick(0);
    scrollTo.mockClear();
    await act(async () => ref.current!.animateToPage(1));
    expect(scrollTo.mock.calls).toEqual([[{ x: 320, y: 0, animated: true }]]);
    expect(onAnimateNextPage.mock.calls).toEqual([[1]]);
    scrollTo.mockClear();
    onAnimateNextPage.mockClear();

    await act(async () => getScrollProps().onScrollBeginDrag!());
    // The cancelled animator reports a same-page offset that needs correction
    // if mistaken for a genuine settlement.
    await settle(315);
    expect(scrollTo).not.toHaveBeenCalled();
    expect(onAnimateNextPage).not.toHaveBeenCalled();

    await tick(100);
    await render(timedCarousel({ ref, onAnimateNextPage, delay: 200 }));
    await tick(200);
    expect(scrollTo).not.toHaveBeenCalled();
    expect(onAnimateNextPage).not.toHaveBeenCalled();
    expect(ref.current!.getCurrentPage()).toBe(1);

    await releaseDrag(315);
    await beginMomentum(315);
    await tick(60);
    expect(scrollTo).not.toHaveBeenCalled();
    expect(onAnimateNextPage).not.toHaveBeenCalled();
    await settle(320);
    expect(onAnimateNextPage.mock.calls).toEqual([[1]]);
    expect(scrollTo).not.toHaveBeenCalled();

    await tick(199);
    expect(onAnimateNextPage.mock.calls).toEqual([[1]]);
    expect(scrollTo).not.toHaveBeenCalled();
    await tick(1);
    expect(onAnimateNextPage.mock.calls).toEqual([[1], [2]]);
    expect(scrollTo.mock.calls).toEqual([[{ x: 640, y: 0, animated: true }]]);
  } finally {
    nodeMock.timers.reset();
    native.Platform.OS = 'ios';
  }
});

test('rearms autoplay at the actual animated target, but not on duplicate completion', async () => {
  const ref = React.createRef<CarouselRef>();
  const onAnimateNextPage = mockPageCallback();
  nodeMock.timers.enable({ apis: ['setTimeout'] });
  try {
    await render(timedCarousel({ ref, onAnimateNextPage }));
    await layout();
    await tick(0);
    scrollTo.mockClear();
    await act(async () => ref.current!.animateToPage(1));
    expect(scrollTo.mock.calls).toEqual([[{ x: 320, y: 0, animated: true }]]);
    expect(onAnimateNextPage.mock.calls).toEqual([[1]]);

    await tick(60);
    await settle(320);
    await tick(40);
    expect(ref.current!.getCurrentPage()).toBe(1);
    await tick(20);
    await settle(320);
    expect(onAnimateNextPage.mock.calls).toEqual([[1]]);
    expect(scrollTo).toHaveBeenCalledTimes(1);
    await tick(39);
    expect(ref.current!.getCurrentPage()).toBe(1);
    await tick(1);
    expect(onAnimateNextPage.mock.calls).toEqual([[1], [2]]);
  } finally {
    nodeMock.timers.reset();
  }
});

test('appending a slide does not interrupt an animation to an unchanged slot', async () => {
  const ref = React.createRef<CarouselRef>();
  const onAnimateNextPage = mockPageCallback();
  nodeMock.timers.enable({ apis: ['setTimeout'] });
  try {
    await render(timedCarousel({ ref, onAnimateNextPage }));
    await layout();
    await tick(0);
    scrollTo.mockClear();
    await act(async () => ref.current!.animateToPage(1));
    expect(scrollTo.mock.calls).toEqual([[{ x: 320, y: 0, animated: true }]]);
    await render(timedCarousel({ ref, onAnimateNextPage, count: 4 }));
    expect(getScrollView().children).toHaveLength(4);
    expect(scrollTo).toHaveBeenCalledTimes(1);
    expect(onAnimateNextPage.mock.calls).toEqual([[1]]);

    await tick(60);
    await settle(320);
    await tick(99);
    expect(onAnimateNextPage.mock.calls).toEqual([[1]]);
    await tick(1);
    expect(onAnimateNextPage.mock.calls).toEqual([[1], [2]]);

    // No native completion for the next command: the fallback still advances.
    await tick(100);
    expect(onAnimateNextPage.mock.calls).toEqual([[1], [2], [3]]);
  } finally {
    nodeMock.timers.reset();
  }
});

test('updates height without jumping and coalesces rapid width placements', async () => {
  nodeMock.timers.enable({ apis: ['setTimeout'] });
  try {
    await render(
      <Carousel autoplay={false}>
        <Text>A</Text>
        <Text>B</Text>
      </Carousel>
    );
    await layout();
    await tick(0);
    scrollTo.mockClear();
    await layout();
    await layout(320, 240);
    await tick(0);
    expect(scrollTo).not.toHaveBeenCalled();
    expect(styleOf(getScrollView().children[0])).toEqual({
      width: 320,
      height: 240
    });

    await layout(360);
    await layout(400);
    expect(scrollTo).not.toHaveBeenCalled();
    await tick(0);
    expect(scrollTo.mock.calls).toEqual([[{ x: 800, y: 0, animated: false }]]);

    scrollTo.mockClear();
    await layout(480);
    await act(async () => root.unmount());
    await tick(0);
    expect(scrollTo).not.toHaveBeenCalled();
  } finally {
    nodeMock.timers.reset();
  }
});

test.each([true, false])(
  'places page zero when switching isLooped to %s',
  async isLooped => {
    const onAnimateNextPage = mockPageCallback();
    const carousel = (loop: boolean) => (
      <Carousel
        autoplay={false}
        isLooped={loop}
        onAnimateNextPage={onAnimateNextPage}
      >
        <Text>First page</Text>
        <Text>Second page</Text>
      </Carousel>
    );
    await render(carousel(!isLooped));
    await measure();
    scrollTo.mockClear();
    await render(carousel(isLooped));
    await tickLayout();
    expect(scrollTo.mock.calls).toEqual([
      [{ x: isLooped ? 640 : 0, y: 0, animated: false }]
    ]);
    expect(onAnimateNextPage).not.toHaveBeenCalled();
  }
);

test('a loop toggle does not interrupt an animation to an unchanged slot', async () => {
  const ref = React.createRef<CarouselRef>();
  const onAnimateNextPage = mockPageCallback();
  const carousel = (isLooped: boolean) => (
    <Carousel
      ref={ref}
      delay={100}
      isLooped={isLooped}
      onAnimateNextPage={onAnimateNextPage}
    >
      <Text>First page</Text>
      <Text>Second page</Text>
      <Text>Third page</Text>
    </Carousel>
  );
  nodeMock.timers.enable({ apis: ['setTimeout'] });
  try {
    await render(carousel(false));
    await layout();
    await tick(0);
    scrollTo.mockClear();
    await act(async () => ref.current!.animateToPage(1));
    await render(carousel(true));
    await tick(60);
    expect(scrollTo.mock.calls).toEqual([[{ x: 320, y: 0, animated: true }]]);
    await settle(320);
    await tick(99);
    expect(onAnimateNextPage.mock.calls).toEqual([[1]]);
    await tick(1);
    expect(onAnimateNextPage.mock.calls).toEqual([[1], [2]]);
  } finally {
    nodeMock.timers.reset();
  }
});

test('a pixel-rounded Android placement echo does not scroll or postpone autoplay', async () => {
  const onAnimateNextPage = mockPageCallback();
  native.Platform.OS = 'android';
  nodeMock.timers.enable({ apis: ['setTimeout'] });
  try {
    await render(
      <Carousel delay={100} onAnimateNextPage={onAnimateNextPage}>
        <Text>First page</Text>
        <Text>Second page</Text>
        <Text>Third page</Text>
      </Carousel>
    );
    await layout(320.2);
    await tick(60);
    const [[placement], [workaround]] = scrollTo.mock.calls;
    expect(placement).toMatchObject({ animated: false });
    expect(workaround).toEqual({ ...placement, animated: true });
    const scale = native.PixelRatio.get();
    const nativeOffset = Math.round(placement.x * scale) / scale;
    expect(nativeOffset).not.toBe(placement.x);
    await settle(nativeOffset);
    expect(scrollTo).toHaveBeenCalledTimes(2);
    expect(onAnimateNextPage).not.toHaveBeenCalled();

    await tick(39);
    expect(onAnimateNextPage).not.toHaveBeenCalled();
    await tick(1);
    expect(onAnimateNextPage.mock.calls).toEqual([[1]]);
  } finally {
    nodeMock.timers.reset();
    native.Platform.OS = 'ios';
  }
});

test('places the initial logical page when slides arrive in a measured empty carousel', async () => {
  const ref = React.createRef<CarouselRef>();
  const onAnimateNextPage = mockPageCallback();
  const onPageBeingChanged = mockPageCallback();
  const carousel = (children: ReactNode) => (
    <Carousel
      ref={ref}
      autoplay={false}
      currentPage={2}
      onAnimateNextPage={onAnimateNextPage}
      onPageBeingChanged={onPageBeingChanged}
    >
      {children}
    </Carousel>
  );
  await render(carousel(null));
  await measure();
  await act(async () => {
    getScrollProps().onScroll(scrollEvent(320));
    getScrollProps().onMomentumScrollEnd!(scrollEvent(0));
    ref.current!.animateToPage(0);
  });
  expect(scrollTo).not.toHaveBeenCalled();
  expect(ref.current!.getCurrentPage()).toBe(2);
  expect(onPageBeingChanged).not.toHaveBeenCalled();

  await render(
    carousel([
      <Text key="a">A</Text>,
      <Text key="b">B</Text>,
      <Text key="c">C</Text>
    ])
  );
  await tickLayout();
  expect(scrollTo.mock.calls).toEqual([[{ x: 640, y: 0, animated: false }]]);
  expect(ref.current!.getCurrentPage()).toBe(2);
  expect(onAnimateNextPage).not.toHaveBeenCalled();
});

test.each([
  ['zero width', 0, [0, 320]],
  ['nonfinite width', Infinity, [0, 320]],
  ['nonfinite offsets', 320, [NaN, Infinity, -Infinity]]
])(
  'ignores scroll and momentum events with %s',
  async (_label, width, offsets) => {
    const ref = React.createRef<CarouselRef>();
    const onAnimateNextPage = mockPageCallback();
    const onPageBeingChanged = mockPageCallback();
    await render(
      <Carousel
        ref={ref}
        autoplay={false}
        currentPage={1}
        onAnimateNextPage={onAnimateNextPage}
        onPageBeingChanged={onPageBeingChanged}
      >
        <Text>First page</Text>
        <Text>Second page</Text>
      </Carousel>
    );
    if (width !== 0) {
      await measure(width);
      if (Number.isFinite(width)) scrollTo.mockClear();
    }
    for (const x of offsets) {
      await act(async () => {
        getScrollProps().onScroll(scrollEvent(x));
        getScrollProps().onMomentumScrollEnd!(scrollEvent(x));
      });
      expect(ref.current!.getCurrentPage()).toBe(1);
    }
    expect(onPageBeingChanged).not.toHaveBeenCalled();
    expect(onAnimateNextPage).not.toHaveBeenCalled();
    expect(scrollTo).not.toHaveBeenCalled();
  }
);

test('keeps a valid imperative selection before layout and only scrolls once measured', async () => {
  const ref = React.createRef<CarouselRef>();
  const onAnimateNextPage = mockPageCallback();
  await render(
    <Carousel ref={ref} autoplay={false} onAnimateNextPage={onAnimateNextPage}>
      <Text>First page</Text>
      <Text>Second page</Text>
    </Carousel>
  );
  await act(async () => ref.current!.animateToPage(1));
  expect(ref.current!.getCurrentPage()).toBe(1);
  expect(onAnimateNextPage.mock.calls).toEqual([[1]]);
  expect(scrollTo).not.toHaveBeenCalled();

  await measure();
  expect(scrollTo.mock.calls).toEqual([[{ x: 320, y: 0, animated: false }]]);
});

test('pressing the active bullet does not scroll, notify, or reset the autoplay deadline', async () => {
  const onAnimateNextPage = mockPageCallback();
  nodeMock.timers.enable({ apis: ['setTimeout'] });
  try {
    await render(
      <Carousel
        bullets
        delay={100}
        isLooped={false}
        pageInfo
        onAnimateNextPage={onAnimateNextPage}
      >
        <Text>First page</Text>
        <Text>Second page</Text>
      </Carousel>
    );
    await layout();
    await act(async () => nodeMock.timers.tick(60));
    scrollTo.mockClear();
    const [activeBullet] = root.container.queryAll(
      node => node.type === native.TouchableWithoutFeedback
    );
    await act(async () => buttonProps(activeBullet).onPress());
    expect(scrollTo).not.toHaveBeenCalled();
    expect(onAnimateNextPage).not.toHaveBeenCalled();
    await act(async () => nodeMock.timers.tick(39));
    expect(byText('1 / 2')).toHaveLength(1);
    await act(async () => nodeMock.timers.tick(1));
    expect(byText('2 / 2')).toHaveLength(1);
    expect(scrollTo.mock.calls).toEqual([[{ x: 320, y: 0, animated: true }]]);
    expect(onAnimateNextPage.mock.calls).toEqual([[1]]);
  } finally {
    nodeMock.timers.reset();
  }
});

test('clamps and repositions the current page when children are removed', async () => {
  const ref = React.createRef<CarouselRef>();
  const onAnimateNextPage = mockPageCallback();
  const first = (
    <View key="first">
      <Text>First page</Text>
    </View>
  );
  const second = (
    <View key="second">
      <Text>Second page</Text>
    </View>
  );
  const third = (
    <View key="third">
      <Text>Third page</Text>
    </View>
  );
  const carousel = (children: ReactNode) => (
    <Carousel
      ref={ref}
      autoplay={false}
      pageInfo
      currentPage={2}
      onAnimateNextPage={onAnimateNextPage}
    >
      {children}
    </Carousel>
  );
  await render(carousel([first, second, third]));
  await measure();
  expect(byText('3 / 3')).toHaveLength(1);
  expect(scrollTo.mock.calls).toEqual([[{ x: 640, y: 0, animated: false }]]);

  // Shrink by two so ordinary loop wrapping cannot substitute for clamping.
  scrollTo.mockClear();
  scrollTo.mockImplementationOnce(() => {
    expect(ref.current!.getCurrentPage()).toBe(0);
  });
  await render(carousel(first));
  await tickLayout();
  expect(scrollTo.mock.calls).toEqual([[{ x: 0, y: 0, animated: false }]]);
  const [[{ x }]] = scrollTo.mock.calls;
  await act(async () => getScrollProps().onMomentumScrollEnd!(scrollEvent(x)));
  expect(scrollTo).toHaveBeenCalledTimes(1);
  expect(onAnimateNextPage.mock.calls).toEqual([[0]]);
  expect(ref.current!.getCurrentPage()).toBe(0);
  expect(byText('1 / 1')).toHaveLength(1);
  expect(byText('First page')).toHaveLength(1);
  expect(byText('Second page')).toHaveLength(0);
  expect(byText('Third page')).toHaveLength(0);
});

test('keyed stateful slides keep their original instances when reordered in a loop', async () => {
  const ref = React.createRef<CarouselRef>();
  let nextInstance = 0;
  function Slide({ id }: { id: string }) {
    const [instance] = React.useState(() => {
      nextInstance += 1;
      return nextInstance;
    });
    return <Text>{`${id}:${instance}`}</Text>;
  }
  const carousel = (ids: string[]) => (
    <Carousel autoplay={false} currentPage={1} ref={ref}>
      {ids.map(id => (
        <Slide id={id} key={id} />
      ))}
    </Carousel>
  );
  const slideContents = () =>
    getScrollView().children.map(
      slot => host(host(host(slot).children[0]).children[0]).children[0]
    );

  await render(carousel(['a', 'copy:a', 'c']));
  const [a, b, c, aCopy, bCopy] = slideContents();
  expect(aCopy).not.toBe(a);
  expect(bCopy).not.toBe(b);

  await render(carousel(['copy:a', 'c', 'a']));
  const [newB, newC, newA, newBCopy, cCopy] = slideContents();
  expect([newB, newC, newA, newBCopy]).toEqual([b, c, a, bCopy]);
  expect(cCopy).not.toBe(c);
  expect(ref.current!.getCurrentPage()).toBe(1);
});

const styleOf = (node: Parameters<typeof host>[0]) =>
  hostProps<{ style?: HostStyle }>(node).style;
function flattenStyle(style: HostStyle) {
  const styles: unknown[] = [style];
  return Object.assign(
    {},
    ...styles.flat(Infinity)
  ) as import('react-native').ViewStyle;
}
const buttonProps = (node: TestInstance) => hostProps<ControlHostProps>(node);
const bulletTargets = () =>
  root.container.queryAll(
    node => node.type === native.TouchableWithoutFeedback
  );
const arrowTargets = () =>
  root.container.queryAll(node => node.type === native.TouchableOpacity);
const controlProps = (node: TestInstance) => {
  const {
    accessibilityRole,
    accessibilityLabel,
    accessibilityState,
    disabled
  } = buttonProps(node);
  return {
    accessibilityRole,
    accessibilityLabel,
    accessibilityState,
    disabled
  };
};

function expectMinimumTouchTarget(style: HostStyle) {
  const { minWidth, minHeight } = flattenStyle(style);
  expect(minWidth).toBeGreaterThanOrEqual(48);
  expect(minHeight).toBeGreaterThanOrEqual(48);
}

test('bullets expose one named button per logical slide and update selected state', async () => {
  const carousel = (props?: CarouselProps) => (
    <Carousel autoplay={false} bullets {...props}>
      <Text>First page</Text>
      <Text>Second page</Text>
    </Carousel>
  );
  const chosenBulletStyle = { backgroundColor: 'blue' };
  const getBulletAccessibilityLabel = (index: number, count: number) =>
    `Diapositiva ${index + 1} de ${count}`;
  await render(carousel());
  const [first, second] = bulletTargets();
  expect(bulletTargets()).toHaveLength(2);
  expect(controlProps(first)).toMatchObject({
    accessibilityRole: 'button',
    accessibilityLabel: 'Go to slide 1 of 2',
    accessibilityState: { selected: true }
  });
  expect(controlProps(second)).toMatchObject({
    accessibilityRole: 'button',
    accessibilityLabel: 'Go to slide 2 of 2',
    accessibilityState: { selected: false }
  });
  for (const bullet of [first, second]) {
    expect(buttonProps(bullet).hitSlop).toBeUndefined();
    const [target] = bullet.children;
    expectMinimumTouchTarget(styleOf(target));
    expect(flattenStyle(styleOf(host(target).children[0]))).toMatchObject({
      width: 10,
      height: 10
    });
  }

  await render(carousel({ getBulletAccessibilityLabel, chosenBulletStyle }));
  await act(async () => buttonProps(bulletTargets()[1]).onPress());
  const [unselected, selected] = bulletTargets();
  expect(buttonProps(unselected).accessibilityState.selected).toBe(false);
  expect(buttonProps(selected).accessibilityState.selected).toBe(true);
  expect(buttonProps(selected).accessibilityLabel).toBe('Diapositiva 2 de 2');
  expect(
    flattenStyle(styleOf(host(selected.children[0]).children[0]))
  ).toMatchObject(chosenBulletStyle);
});

test('arrows have default button labels, touch targets, and disabled non-loop edges', async () => {
  const onAnimateNextPage = mockPageCallback();
  const arrowStyle = { backgroundColor: 'blue' };
  await render(
    <Carousel
      autoplay={false}
      isLooped={false}
      arrows
      arrowStyle={arrowStyle}
      onAnimateNextPage={onAnimateNextPage}
    >
      <Text>First page</Text>
      <Text>Second page</Text>
    </Carousel>
  );
  const [left, right] = arrowTargets();
  expect(controlProps(left)).toMatchObject({
    accessibilityRole: 'button',
    accessibilityLabel: 'Previous slide',
    accessibilityState: { disabled: true },
    disabled: true
  });
  expect(controlProps(right)).toMatchObject({
    accessibilityRole: 'button',
    accessibilityLabel: 'Next slide',
    accessibilityState: { disabled: false },
    disabled: false
  });
  for (const arrow of [left, right]) {
    expect(buttonProps(arrow).hitSlop).toBeUndefined();
    expectMinimumTouchTarget(buttonProps(arrow).style);
    expect(flattenStyle(buttonProps(arrow).style)).toMatchObject(arrowStyle);
  }
  expect(byText('Left')).toHaveLength(1);
  expect(byText('Right')).toHaveLength(1);
  await act(async () => buttonProps(right).onPress());
  expect(arrowTargets().map(arrow => buttonProps(arrow).disabled)).toEqual([
    false,
    true
  ]);
  expect(onAnimateNextPage.mock.calls).toEqual([[1]]);
});

test('arrows can have localized labels and disable only when too few slides can loop', async () => {
  const carousel = (count: number) => (
    <Carousel
      autoplay={false}
      arrows
      leftArrowAccessibilityLabel="Diapositiva anterior"
      rightArrowAccessibilityLabel="Diapositiva siguiente"
      leftArrowText="‹"
      rightArrowText="›"
    >
      {Array.from({ length: count }, (_, i) => (
        <Text key={i}>{i}</Text>
      ))}
    </Carousel>
  );
  for (const count of [2, 1, 0]) {
    await render(carousel(count));
    const disabled = count < 2;
    const [left, right] = arrowTargets();
    expect(controlProps(left)).toMatchObject({
      accessibilityLabel: 'Diapositiva anterior',
      disabled,
      accessibilityState: { disabled }
    });
    expect(controlProps(right)).toMatchObject({
      accessibilityLabel: 'Diapositiva siguiente',
      disabled,
      accessibilityState: { disabled }
    });
    expect(byText('‹')).toHaveLength(1);
    expect(byText('›')).toHaveLength(1);
  }
});

const indexedCarousel = ({ count = 10, ...props }: TimedCarouselProps) => (
  <Carousel autoplay={false} {...props}>
    {Array.from({ length: count }, (_, i) => (
      <Text key={i}>{`Slide ${i}`}</Text>
    ))}
  </Carousel>
);

const measureStrip = (width: number) =>
  act(async () => getScrollProps().onContentSizeChange?.(width, 180));

// Capture physical travel, not just the requested logical page. In the native
// ScrollView, an offset past the last full slot is clipped at the right edge.
const getAnimatedRoute = (startOffset: number, width: number) => {
  const slots = getScrollView().children;
  const maxOffset = (slots.length - 1) * width;
  const contentStyle = getScrollProps().contentContainerStyle.at(-1)!;
  expect(contentStyle.width).toBe(slots.length * width);
  const commands = scrollTo.mock.calls.map(([command]) => command);
  const animation = commands.pop()!;
  expect(animation.animated).toBe(true);
  expect(commands.length).toBeLessThanOrEqual(1);
  if (commands.length) expect(commands[0].animated).toBe(false);
  const start = (commands[0]?.x ?? startOffset) / width;
  const end = animation.x / width;
  expect(start).toBeGreaterThanOrEqual(0);
  expect(start * width).toBeLessThanOrEqual(maxOffset);
  expect(end).toBeGreaterThanOrEqual(0);
  expect(end * width).toBeLessThanOrEqual(maxOffset);
  const span = slots.slice(Math.min(start, end), Math.max(start, end) + 1);
  if (end < start) span.reverse();
  return span.map(slot =>
    Number(
      textContent(
        host(slot).queryAll(node => node.type === native.Text)[0].children[0]
      ).slice(6)
    )
  );
};

test.each([
  [10, 8, 1, [8, 9, 0, 1]],
  [10, 8, 2, [8, 9, 0, 1, 2]],
  [10, 2, 8, [2, 1, 0, 9, 8]],
  [10, 7, 2, [7, 8, 9, 0, 1, 2]], // Forward wins a ref tie, even across the seam.
  [10, 3, 0, [3, 2, 1, 0]],
  [10, 0, 3, [0, 1, 2, 3]],
  [2, 0, 1, [0, 1]],
  [2, 1, 0, [1, 0]],
  [101, 100, 49, [100, ...Array.from({ length: 50 }, (_, i) => i)]],
  [101, 49, 100, [...Array.from({ length: 50 }, (_, i) => 49 - i), 100]]
])(
  'animates the shortest physical route (%i slides, %i → %i)',
  async (count, from, to, route) => {
    const width = 100;
    const ref = React.createRef<CarouselRef>();
    const changed = mockPageCallback();
    await render(
      indexedCarousel({
        ref,
        count,
        currentPage: from,
        onAnimateNextPage: changed
      })
    );
    await measure(width);
    const [[{ x: startOffset }]] = scrollTo.mock.calls;
    const originals = getScrollView().children.slice(0, count);
    scrollTo.mockClear();

    await act(async () => ref.current!.animateToPage(to));
    expect(ref.current!.getCurrentPage()).toBe(to);
    expect(changed.mock.calls).toEqual([[to]]);
    const strip = getScrollView();
    const length = strip.children.length;
    expect(length).toBeLessThan(count * 2 + 1);
    if (length > count + 2) {
      expect(scrollTo).not.toHaveBeenCalled();
      await measureStrip((count + 2) * width);
      expect(scrollTo).not.toHaveBeenCalled();
      await measureStrip(length * width);
    }
    expect(getAnimatedRoute(startOffset, width)).toEqual(route);
    const [{ x: destination }] = scrollTo.mock.calls.at(-1)!;
    await settle(destination);
    expect(scrollTo.mock.calls.at(-1)![0].x).toBe((to || count) * width);
    expect(getScrollView().children).toHaveLength(count + 2);
    expect(
      getScrollView()
        .children.slice(0, count)
        .every((node, i) => node === originals[i])
    ).toBe(true);
    expect(changed.mock.calls).toEqual([[to]]);
  }
);

test('two-slide arrows keep their direction in both ties, and autoplay stays forward', async () => {
  const ref = React.createRef<CarouselRef>();
  nodeMock.timers.enable({ apis: ['setTimeout'] });
  try {
    await render(
      indexedCarousel({
        count: 2,
        ref,
        arrows: true,
        autoplay: true,
        delay: 100
      })
    );
    await layout(100);
    await tick(0);
    const [previous, next] = root.container.queryAll(
      node => node.type === native.TouchableOpacity
    );
    scrollTo.mockClear();
    await act(async () => buttonProps(previous).onPress());
    expect(scrollTo.mock.calls).toEqual([[{ x: 100, y: 0, animated: true }]]); // 2 → 1
    await settle(100);
    scrollTo.mockClear();
    await act(async () => buttonProps(previous).onPress());
    expect(scrollTo.mock.calls).toEqual([[{ x: 0, y: 0, animated: true }]]); // 1 → 0
    await settle(0);
    expect(scrollTo.mock.calls.at(-1)).toEqual([
      { x: 200, y: 0, animated: false }
    ]);
    scrollTo.mockClear();
    await act(async () => buttonProps(next).onPress());
    expect(scrollTo.mock.calls).toEqual([
      [{ x: 0, y: 0, animated: false }],
      [{ x: 100, y: 0, animated: true }]
    ]); // 0 → 1
    await settle(100);
    scrollTo.mockClear();
    await tick(100);
    expect(scrollTo.mock.calls).toEqual([[{ x: 200, y: 0, animated: true }]]); // 1 → 2
    expect(ref.current!.getCurrentPage()).toBe(0);
  } finally {
    nodeMock.timers.reset();
  }
});

const sampleScroll = (x: number) =>
  act(async () => getScrollProps().onScroll(scrollEvent(x)));

test('a replacement reverses from the visible fractional offset, not the eager target', async () => {
  const changed = mockPageCallback();
  const predicted = mockPageCallback();
  const ref = React.createRef<CarouselRef>();
  await render(
    indexedCarousel({
      currentPage: 8,
      ref,
      onAnimateNextPage: changed,
      onPageBeingChanged: predicted
    })
  );
  await measure(100);
  await act(async () => ref.current!.animateToPage(2));
  await measureStrip(1300);
  await sampleScroll(970);
  scrollTo.mockClear();
  predicted.mockClear();
  await act(async () => ref.current!.animateToPage(8));
  expect(scrollTo.mock.calls).toEqual([[{ x: 800, y: 0, animated: true }]]);
  await sampleScroll(960);
  expect(predicted.mock.calls).toEqual([[9]]);
  await settle(1200);
  expect(getScrollView().children).toHaveLength(13);
  await settle(800);
  await settle(1200);
  expect(ref.current!.getCurrentPage()).toBe(8);
  expect(changed.mock.calls).toEqual([[2], [8]]);
  expect(getScrollView().children).toHaveLength(12);
  expect(scrollTo).toHaveBeenCalledTimes(1);
});

test.each([false, true])(
  'preserves fractional progress and direction when rebasing (echo: %s)',
  async echo => {
    const predicted = mockPageCallback();
    const ref = React.createRef<CarouselRef>();
    await render(
      indexedCarousel({ currentPage: 3, ref, onPageBeingChanged: predicted })
    );
    await measure(100);
    await act(async () => ref.current!.animateToPage(0));
    await sampleScroll(120);
    scrollTo.mockClear();
    predicted.mockClear();
    await act(async () => ref.current!.animateToPage(9));
    expect(scrollTo.mock.calls).toEqual([[{ x: 120, y: 0, animated: false }]]);
    await measureStrip(1300);
    expect(scrollTo.mock.calls.slice(1)).toEqual([
      [{ x: 1120, y: 0, animated: false }],
      [{ x: 900, y: 0, animated: true }]
    ]);
    if (echo) await sampleScroll(1120);
    expect(predicted).not.toHaveBeenCalled();
    await sampleScroll(1080);
    expect(predicted.mock.calls).toEqual([[0]]);
    await settle(900);
    expect(ref.current!.getCurrentPage()).toBe(9);
    expect(getScrollView().children).toHaveLength(12);
  }
);

test.each([
  'reduce motion before layout',
  'reduce motion in flight',
  'resize',
  'count update'
])(
  'cancels a temporary strip on %s and places only the canonical target',
  async interruption => {
    const ref = React.createRef<CarouselRef>();
    await render(indexedCarousel({ ref, currentPage: 8 }));
    await measure(100);
    await act(async () => ref.current!.animateToPage(2));
    const staleLayout = getScrollProps().onContentSizeChange;
    if (interruption !== 'reduce motion before layout')
      await measureStrip(1300);
    scrollTo.mockClear();
    if (interruption === 'resize') {
      await measure(200);
    } else if (interruption === 'count update') {
      await render(indexedCarousel({ ref, count: 9 }));
      await tickLayout();
    } else {
      await setReduceMotion(true);
    }
    await act(async () => staleLayout!(1300, 180));
    await settle(1200);
    expect(ref.current!.getCurrentPage()).toBe(2);
    expect(scrollTo.mock.calls).toEqual([
      [{ x: interruption === 'resize' ? 400 : 200, y: 0, animated: false }]
    ]);
    expect(getScrollView().children).toHaveLength(
      interruption === 'count update' ? 11 : 12
    );
  }
);

test('an expanded web strip settles at the animated target and shrinks again', async () => {
  native.Platform.OS = 'web';
  const ref = React.createRef<CarouselRef>();
  const changed = mockPageCallback();
  nodeMock.timers.enable({ apis: ['setTimeout'] });
  try {
    await render(
      indexedCarousel({ currentPage: 8, ref, onAnimateNextPage: changed })
    );
    await layout(100);
    await tick(0);
    scrollTo.mockClear();
    await act(async () => ref.current!.animateToPage(2));
    await measureStrip(1300);
    expect(getAnimatedRoute(800, 100)).toEqual([8, 9, 0, 1, 2]);
    await act(async () => getScrollProps().onScroll(scrollEvent(1200)));
    await tick(150);
    expect(scrollTo.mock.calls.at(-1)).toEqual([
      { x: 200, y: 0, animated: false }
    ]);
    expect(getScrollView().children).toHaveLength(12);
    expect(changed.mock.calls).toEqual([[2]]);
  } finally {
    nodeMock.timers.reset();
    native.Platform.OS = 'ios';
  }
});

test.each(['hold', 'scroll', 'live offset', 'wheel', 'touch move'])(
  'handles web %s before the expanded strip is measured',
  async input => {
    native.Platform.OS = 'web';
    const ref = React.createRef<CarouselRef>();
    const touch = (clientX: number) => ({
      nativeEvent: { touches: [{ clientX, clientY: 0 }] }
    });
    nodeMock.timers.enable({ apis: ['setTimeout'] });
    try {
      webNode = { scrollLeft: 0 };
      await render(indexedCarousel({ currentPage: 8, ref }));
      const mountedHandler = getScrollProps().onContentSizeChange;
      expect(typeof mountedHandler).toBe('function');
      await layout(100);
      await tick(0);
      scrollTo.mockClear();
      await act(async () => ref.current!.animateToPage(2));
      const props = getScrollProps();
      if (input === 'wheel') {
        await act(async () => props.onWheel!({ deltaX: 100, deltaY: 0 }));
      } else if (input === 'live offset') {
        webNode.scrollLeft = 900; // Layout can arrive before the scroll event.
      } else {
        await act(async () => props.onTouchStart!(touch(100)));
        if (input === 'touch move')
          await act(async () => props.onTouchMove!(touch(40)));
        if (input === 'scroll') {
          webNode.scrollLeft = 900;
          await sampleScroll(900);
        }
      }
      expect(props.onContentSizeChange).toBe(mountedHandler);
      await measureStrip(1300);
      expect(scrollTo).not.toHaveBeenCalled();
      if (input !== 'wheel' && input !== 'live offset') {
        await tick(2000);
        expect(scrollTo).not.toHaveBeenCalled();
        await act(async () =>
          props.onTouchEnd!({ nativeEvent: { touches: [] } })
        );
      }
      if (input === 'hold') {
        expect(scrollTo.mock.calls).toEqual([
          [{ x: 1200, y: 0, animated: true }]
        ]);
      } else {
        await tick(150);
        expect(scrollTo).not.toHaveBeenCalled();
        expect(ref.current!.getCurrentPage()).toBe(
          input === 'scroll' || input === 'live offset' ? 9 : 8
        );
        expect(getScrollView().children).toHaveLength(12);
      }
    } finally {
      nodeMock.timers.reset();
      native.Platform.OS = 'ios';
    }
  }
);

test('non-looped native ref navigation uses the direct route and does not add copies', async () => {
  const ref = React.createRef<CarouselRef>();
  await render(indexedCarousel({ ref, isLooped: false, currentPage: 8 }));
  await measure(100);
  scrollTo.mockClear();
  await act(async () => ref.current!.animateToPage(1));
  expect(scrollTo.mock.calls).toEqual([[{ x: 100, y: 0, animated: true }]]);
  expect(getAnimatedRoute(800, 100)).toEqual([8, 7, 6, 5, 4, 3, 2, 1]);
  await measureStrip(1000);
  await settle(100);
  expect(getScrollView().children).toHaveLength(10);
  expect(scrollTo).toHaveBeenCalledTimes(1);
});

test.each([1, 2])(
  'settles a wrap to page %i when native never reports completion',
  async page => {
    const ref = React.createRef<CarouselRef>();
    const changed = mockPageCallback();
    nodeMock.timers.enable({ apis: ['setTimeout'] });
    try {
      await render(
        indexedCarousel({ currentPage: 8, ref, onAnimateNextPage: changed })
      );
      await layout(100);
      await tick(0);
      scrollTo.mockClear();
      await act(async () => ref.current!.animateToPage(page));
      if (page === 2) await measureStrip(1300);
      const endpoint = (10 + page) * 100;
      expect(scrollTo.mock.calls).toEqual([
        [{ x: endpoint, y: 0, animated: true }]
      ]);
      await tick(2000);
      await settle(endpoint);
      expect(scrollTo.mock.calls.at(-1)).toEqual([
        { x: page * 100, y: 0, animated: false }
      ]);
      expect(getScrollView().children).toHaveLength(12);
      expect(changed.mock.calls).toEqual([[page]]);
    } finally {
      nodeMock.timers.reset();
    }
  }
);

test.each([2, 9])(
  'Reduce Motion places page %i when enabled before React commits the command',
  async page => {
    const ref = React.createRef<CarouselRef>();
    await render(indexedCarousel({ currentPage: 8, ref }));
    await measure(100);
    scrollTo.mockClear();
    await act(async () => {
      ref.current!.animateToPage(page);
      reduceMotionChanged(true);
    });
    expect(scrollTo.mock.calls).toEqual([
      ...(page === 9
        ? ([[{ x: 900, y: 0, animated: true }]] satisfies [ScrollCommand][])
        : []),
      [{ x: page * 100, y: 0, animated: false }]
    ]);
    expect(ref.current!.getCurrentPage()).toBe(page);
    expect(getScrollView().children).toHaveLength(12);
  }
);

test('canonical native completion does not swallow later non-touch momentum', async () => {
  const ref = React.createRef<CarouselRef>();
  const changed = mockPageCallback();
  await render(
    indexedCarousel({ currentPage: 8, ref, onAnimateNextPage: changed })
  );
  await measure(100);
  await act(async () => ref.current!.animateToPage(9));
  await settle(900);
  await sampleScroll(1000);
  await settle(1000);
  expect(ref.current!.getCurrentPage()).toBe(0);
  expect(changed.mock.calls).toEqual([[9], [0]]);
});

test('late native completions cannot undo an actual loop correction', async () => {
  const ref = React.createRef<CarouselRef>();
  const changed = mockPageCallback();
  await render(
    indexedCarousel({ currentPage: 8, ref, onAnimateNextPage: changed })
  );
  await measure(100);
  scrollTo.mockClear();
  await act(async () => ref.current!.animateToPage(1));
  await settle(1100);
  await settle(100); // Canonical correction echo.
  await settle(1100); // Stale command completion.
  await settle(1000); // Stale offset from the old copy.
  expect(scrollTo.mock.calls).toEqual([
    [{ x: 1100, y: 0, animated: true }],
    [{ x: 100, y: 0, animated: false }]
  ]);
  expect(ref.current!.getCurrentPage()).toBe(1);
  expect(changed.mock.calls).toEqual([[1]]);
});

test('a command during a native drag rearms autoplay after release and route fallback', async () => {
  const ref = React.createRef<CarouselRef>();
  const changed = mockPageCallback();
  nodeMock.timers.enable({ apis: ['setTimeout'] });
  try {
    await render(
      indexedCarousel({
        currentPage: 8,
        ref,
        autoplay: true,
        delay: 100,
        onAnimateNextPage: changed
      })
    );
    await layout(100);
    await tick(0);
    await beginDrag();
    await act(async () => ref.current!.animateToPage(2));
    await releaseDrag(800);
    await tick(2000);
    expect(scrollTo.mock.calls.at(-1)).toEqual([
      { x: 200, y: 0, animated: false }
    ]);
    expect(changed.mock.calls).toEqual([[2]]);
    await tick(100);
    expect(changed.mock.calls).toEqual([[2], [3]]);
  } finally {
    nodeMock.timers.reset();
  }
});

test.each(['scroll first', 'measure first'])(
  'web paging snap during a fractional freeze does not cancel the replacement (%s)',
  async delivery => {
    native.Platform.OS = 'web';
    const ref = React.createRef<CarouselRef>();
    const changed = mockPageCallback();
    nodeMock.timers.enable({ apis: ['setTimeout'] });
    try {
      const node = { scrollLeft: 0 };
      webNode = node;
      scrollTo.mockImplementation(({ x, animated }) => {
        if (!animated) node.scrollLeft = Math.round(x / 320) * 320;
      });
      await render(
        indexedCarousel({
          count: 8,
          currentPage: 5,
          ref,
          onAnimateNextPage: changed
        })
      );
      await layout(320);
      await tick(0);
      await act(async () => ref.current!.animateToPage(0));
      webNode.scrollLeft = 2180;
      await sampleScroll(2180);
      scrollTo.mockClear();
      await act(async () => ref.current!.animateToPage(2));
      expect(webNode.scrollLeft).toBe(2240);
      if (delivery === 'scroll first') {
        await sampleScroll(2180); // A queued sample of the superseded command.
        await sampleScroll(2240);
      }
      await measureStrip(3520);
      expect(scrollTo.mock.calls).toEqual([
        [{ x: 2240, y: 0, animated: false }],
        [{ x: 3200, y: 0, animated: true }]
      ]);
      webNode.scrollLeft = 3200;
      await sampleScroll(delivery === 'measure first' ? 2180 : 3200);
      await tick(150);
      expect(webNode.scrollLeft).toBe(640);
      expect(ref.current!.getCurrentPage()).toBe(2);
      expect(changed.mock.calls).toEqual([[0], [2]]);
      expect(getScrollView().children).toHaveLength(10);
    } finally {
      nodeMock.timers.reset();
      native.Platform.OS = 'ios';
    }
  }
);

test('replacing a pending expansion with its visible source cleans up without a scroll event', async () => {
  native.Platform.OS = 'web';
  const ref = React.createRef<CarouselRef>();
  const changed = mockPageCallback();
  nodeMock.timers.enable({ apis: ['setTimeout'] });
  try {
    webNode = { scrollLeft: 0 };
    await render(
      indexedCarousel({
        currentPage: 8,
        ref,
        autoplay: true,
        delay: 100,
        onAnimateNextPage: changed
      })
    );
    await layout(100);
    await tick(0);
    await act(async () => ref.current!.animateToPage(2));
    expect(getScrollView().children).toHaveLength(13);
    scrollTo.mockClear();
    await act(async () => ref.current!.animateToPage(8));
    expect(getScrollView().children).toHaveLength(12);
    await measureStrip(1300);
    expect(scrollTo).not.toHaveBeenCalled();
    await tick(100);
    expect(scrollTo.mock.calls).toEqual([[{ x: 900, y: 0, animated: true }]]);
    expect(changed.mock.calls).toEqual([[2], [8], [9]]);
  } finally {
    nodeMock.timers.reset();
    native.Platform.OS = 'ios';
  }
});

test('web rebases a fractional offset to a paging slot before starting its replacement', async () => {
  native.Platform.OS = 'web';
  const ref = React.createRef<CarouselRef>();
  const predicted = mockPageCallback();
  try {
    webNode = { scrollLeft: 0 };
    await render(
      indexedCarousel({
        count: 8,
        currentPage: 6,
        ref,
        onPageBeingChanged: predicted
      })
    );
    await measure(320);
    await act(async () => ref.current!.animateToPage(1));
    webNode.scrollLeft = 2640;
    await sampleScroll(2640);
    scrollTo.mockClear();
    predicted.mockClear();
    await act(async () => ref.current!.animateToPage(2));
    expect(scrollTo.mock.calls).toEqual([
      [{ x: 0, y: 0, animated: false }],
      [{ x: 640, y: 0, animated: true }]
    ]);
    await sampleScroll(0);
    expect(predicted).not.toHaveBeenCalled();
  } finally {
    native.Platform.OS = 'ios';
  }
});

test('placement uses the latest ref selection made after width is known but before first placement', async () => {
  native.Platform.OS = 'web';
  const ref = React.createRef<CarouselRef>();
  const changed = mockPageCallback();
  nodeMock.timers.enable({ apis: ['setTimeout'] });
  try {
    webNode = { scrollLeft: 0 };
    await render(
      indexedCarousel({ currentPage: 8, ref, onAnimateNextPage: changed })
    );
    await layout(320);
    await act(async () => ref.current!.animateToPage(2));
    expect(ref.current!.getCurrentPage()).toBe(2);
    expect(scrollTo).not.toHaveBeenCalled();
    await act(async () => {
      ref.current!.animateToPage(3);
      // Both timers can run before React commits the pending selection.
      nodeMock.timers.tick(0);
    });
    await measureStrip(3840);
    expect(webNode.scrollLeft).toBe(960);
    expect(scrollTo.mock.calls).toEqual([[{ x: 960, y: 0, animated: false }]]);
    expect(changed.mock.calls).toEqual([[2], [3]]);
  } finally {
    nodeMock.timers.reset();
    native.Platform.OS = 'ios';
  }
});

test.each(['ios', 'android'] as const)(
  'a corrected %s wrap accepts non-touch momentum only with matching progress',
  async os => {
    native.Platform.OS = os;
    try {
      const ref = React.createRef<CarouselRef>();
      const changed = mockPageCallback();
      await render(
        indexedCarousel({ currentPage: 8, ref, onAnimateNextPage: changed })
      );
      await measure(100);
      await act(async () => ref.current!.animateToPage(1));
      await settle(1100);
      await beginMomentum(100);
      await sampleScroll(100); // Instant correction echo, not progress.
      await settle(200);
      await beginMomentum(1100); // Stale motion from the old copy.
      await sampleScroll(1000);
      await settle(1000);
      await sampleScroll(200); // Unowned progress does not authorize completion.
      await settle(200);
      expect(changed.mock.calls).toEqual([[1]]);
      await beginMomentum(100);
      await sampleScroll(125);
      await settle(1100); // A delayed completion from the superseded copy.
      expect(ref.current!.getCurrentPage()).toBe(1);
      expect(changed.mock.calls).toEqual([[1]]);
      for (const x of [160, 200]) await sampleScroll(x);
      await settle(200);
      expect(ref.current!.getCurrentPage()).toBe(2);
      expect(changed.mock.calls).toEqual([[1], [2]]);
    } finally {
      native.Platform.OS = 'ios';
    }
  }
);

test.each([
  // Delivery, pre-freeze offset, live residual, interrupted page (if any).
  ['scroll first', 2242, 2256, undefined],
  ['measure first', 2242, 2256, undefined],
  ['held touch', 2242, 2256, undefined],
  ['late motion', 2293, 2286, 7],
  ['other direction', 2242, 2232, 7],
  ['reversed residual', 2293, 2286, 7],
  ['crossed into another page', 2242, 2420, 8],
  ['pointer', 2293, 2286, 7],
  ['post-snap residual (scroll first)', 2293, 2286, undefined],
  ['post-snap residual (measure first)', 2293, 2286, undefined]
] as const)(
  'checks live motion after a web expansion freeze (%s)',
  async (delivery, source, residual, interruptedPage) => {
    native.Platform.OS = 'web';
    const ref = React.createRef<CarouselRef>();
    const changed = mockPageCallback();
    nodeMock.timers.enable({ apis: ['setTimeout', 'Date'] });
    try {
      const node = {
        scrollLeft: 0,
        scroll: mock(({ left }: WebScrollCommand) => {
          node.scrollLeft = left;
        })
      };
      webNode = node;
      await render(
        indexedCarousel({ currentPage: 7, ref, onAnimateNextPage: changed })
      );
      await layout(320);
      await tick(0);
      await act(async () => ref.current!.animateToPage(0));
      node.scrollLeft = source;
      await act(async () => ref.current!.animateToPage(2));
      expect(node.scroll).toHaveBeenLastCalledWith({
        left: 2240,
        top: 0,
        behavior: 'instant'
      });
      expect(node.scrollLeft).toBe(2240);
      expect(
        hostProps<{ scrollEventThrottle: number }>(getScrollView())
          .scrollEventThrottle
      ).toBe(1);

      if (delivery === 'late motion') await tick(100);
      if (delivery === 'pointer') {
        hostProps<
          ScrollHostProps & {
            onPointerDown(event: {
              nativeEvent: { pointerType: string };
            }): void;
          }
        >(getScrollView()).onPointerDown({
          nativeEvent: { pointerType: 'mouse' }
        });
      }
      // Even if the freeze reads back correctly, a compositor frame can
      // arrive later and actually move scrollLeft, not just queue an event.
      node.scrollLeft = residual;
      if (delivery === 'held touch') {
        await act(async () => getScrollProps().onTouchStart!());
      }
      if (delivery === 'held touch' || delivery.includes('scroll first')) {
        await sampleScroll(residual);
        await tick(100); // The already observed residual is still at rest.
      }
      if (delivery === 'reversed residual') {
        await sampleScroll(residual);
        node.scrollLeft = 2270; // Still between the freeze and old target.
      }
      await measureStrip(4160);
      if (delivery === 'held touch') {
        expect(scrollTo.mock.calls.at(-1)).toEqual([
          { x: 3200, y: 0, animated: true }
        ]);
        await act(async () =>
          getScrollProps().onTouchEnd!({ nativeEvent: { touches: [] } })
        );
      }
      if (interruptedPage === undefined) {
        expect(scrollTo.mock.calls.at(-1)).toEqual([
          { x: 3840, y: 0, animated: true }
        ]);
        node.scrollLeft = 3840;
        await sampleScroll(3840);
      } else {
        expect(scrollTo.mock.calls.at(-1)).toEqual([
          { x: 3200, y: 0, animated: true }
        ]);
      }
      await tick(150);
      expect(ref.current!.getCurrentPage()).toBe(interruptedPage ?? 2);
      expect(changed.mock.calls).toEqual(
        interruptedPage === undefined
          ? [[0], [2]]
          : [[0], [2], [interruptedPage]]
      );
      expect(getScrollView().children).toHaveLength(12);
    } finally {
      nodeMock.timers.reset();
      native.Platform.OS = 'ios';
    }
  }
);

test.each([
  ['scroll first', undefined],
  ['measure first', undefined],
  ['expired freeze', 9],
  ['pointer before replacement', 9],
  ['outside original bound', 0]
] as const)(
  'replacing a pending web route preserves its freeze checks (%s)',
  async (delivery, interruptedPage) => {
    native.Platform.OS = 'web';
    const ref = React.createRef<CarouselRef>();
    const changed = mockPageCallback();
    nodeMock.timers.enable({ apis: ['setTimeout', 'Date'] });
    try {
      const node = {
        scrollLeft: 0,
        scroll: mock(({ left }: WebScrollCommand) => {
          node.scrollLeft = left;
        })
      };
      webNode = node;
      await render(
        indexedCarousel({ currentPage: 8, ref, onAnimateNextPage: changed })
      );
      await layout(320);
      await tick(0);
      await act(async () => ref.current!.animateToPage(0));
      node.scrollLeft = 2752;
      await act(async () => ref.current!.animateToPage(2));
      expect(node.scrollLeft).toBe(2880);

      if (delivery === 'expired freeze') await tick(50);
      if (delivery === 'pointer before replacement') {
        hostProps<{
          onPointerDown(event: { nativeEvent: { pointerType: string } }): void;
        }>(getScrollView()).onPointerDown({
          nativeEvent: { pointerType: 'mouse' }
        });
      }
      if (delivery === 'outside original bound') {
        node.scrollLeft = 3000;
        await sampleScroll(3000);
      }

      await act(async () => ref.current!.animateToPage(3));
      if (delivery === 'expired freeze') await tick(20);
      node.scrollLeft = delivery === 'outside original bound' ? 3050 : 2920;
      if (delivery === 'scroll first') await sampleScroll(node.scrollLeft);
      await measureStrip(4480);

      if (interruptedPage === undefined) {
        expect(scrollTo.mock.calls.at(-1)).toEqual([
          { x: 4160, y: 0, animated: true }
        ]);
        node.scrollLeft = 4160;
        await sampleScroll(4160);
      }
      await tick(150);
      expect(ref.current!.getCurrentPage()).toBe(interruptedPage ?? 3);
      expect(changed.mock.calls).toEqual(
        interruptedPage === undefined
          ? [[0], [2], [3]]
          : [[0], [2], [3], [interruptedPage]]
      );
    } finally {
      nodeMock.timers.reset();
      native.Platform.OS = 'ios';
    }
  }
);

test('a web expansion freeze does not turn a backward retarget into a forward tie', async () => {
  native.Platform.OS = 'web';
  const ref = React.createRef<CarouselRef>();
  try {
    webNode = { scrollLeft: 0 };
    await render(indexedCarousel({ currentPage: 1, ref }));
    await measure(320);
    await act(async () => ref.current!.animateToPage(3));
    webNode.scrollLeft = 546;
    await sampleScroll(546);
    scrollTo.mockClear();
    await act(async () => ref.current!.animateToPage(7));
    expect(webNode.scrollLeft).toBe(640);
    webNode.scrollLeft = 738; // A fast superseded frame after the paging snap.
    await sampleScroll(738);
    await measureStrip(4160);
    expect(scrollTo.mock.calls).toEqual([
      [{ x: 640, y: 0, animated: false }],
      [{ x: 3840, y: 0, animated: false }],
      [{ x: 2240, y: 0, animated: true }]
    ]);
  } finally {
    native.Platform.OS = 'ios';
  }
});
