import { afterEach, beforeEach, expect, mock, test } from 'bun:test';
import { mock as nodeMock } from 'node:test';
import React, { act } from 'react';
import { createRoot } from 'test-renderer';

// Stub only native hosts; React still runs rendering, refs and lifecycles.
const native = {
  AccessibilityInfo: {
    addEventListener: mock(),
    isReduceMotionEnabled: mock()
  },
  Platform: { OS: 'ios' },
  PixelRatio: { get: () => 3 },
  StyleSheet: { create: styles => styles },
  ScrollView: 'ScrollView',
  Text: 'Text',
  TouchableOpacity: 'TouchableOpacity',
  TouchableWithoutFeedback: 'TouchableWithoutFeedback',
  View: 'View'
};
mock.module('react-native', () => native);
const { default: Carousel } = await import('../index');
const { AccessibilityInfo, ScrollView, Text, View } = native;

let reduceMotionChanged;
let removeReduceMotionSubscription;
let root;
let scrollTo;
let webNode;
let previousActEnvironment;
beforeEach(() => {
  previousActEnvironment = globalThis.IS_REACT_ACT_ENVIRONMENT;
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  removeReduceMotionSubscription = mock();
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
    textComponentTypes: [Text],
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

async function render(element) {
  await act(async () => root.render(element));
}

const byText = text =>
  root.container.queryAll(
    node => node.type === Text && node.children.includes(text)
  );
const scrollEvent = x => ({ nativeEvent: { contentOffset: { x, y: 0 } } });
const getScrollView = () =>
  root.container.queryAll(node => node.type === ScrollView)[0];

async function layout(width = 320, height = 180) {
  const [container] = root.container.children;
  await act(async () => {
    container.props.onLayout({
      nativeEvent: { layout: { width, height } }
    });
  });
}

// Placement happens on a separate tick after layout.
const tickLayout = () =>
  act(async () => new Promise(resolve => setTimeout(resolve, 0)));

async function measure(width) {
  await layout(width);
  await tickLayout();
}

test('renders styled pages and normalizes scroll events at the loop boundary', async () => {
  const ref = React.createRef();
  const onAnimateNextPage = mock();
  const onPageBeingChanged = mock();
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
  expect(ref.current.getCurrentPage()).toBe(2);

  const [container] = root.container.children;
  const [scrollView] = container.queryAll(node => node.type === ScrollView);
  expect(scrollView.props).toMatchObject({
    horizontal: true,
    pagingEnabled: true
  });
  await act(async () => {
    container.props.onLayout({
      nativeEvent: { layout: { width: 320, height: 180 } }
    });
  });
  await tickLayout();
  expect(scrollView.children).toHaveLength(5);
  for (const slot of scrollView.children) {
    expect(slot.type).toBe(View);
    expect(Object.assign({}, ...[slot.props.style].flat(Infinity))).toEqual({
      width: 320,
      height: 180
    });
    const [page] = slot.children;
    expect(page.type).toBe(View);
    expect(Object.assign({}, ...[page.props.style].flat(Infinity))).toEqual({
      height: 180,
      ...pageStyle
    });
  }

  await act(async () => {
    scrollView.props.onScrollBeginDrag();
    scrollView.props.onScroll(scrollEvent(640));
    scrollView.props.onScroll(scrollEvent(800));
    scrollView.props.onScrollEndDrag(scrollEvent(800));
    scrollView.props.onMomentumScrollBegin(scrollEvent(800));
  });
  expect(onPageBeingChanged.mock.calls).toEqual([[2], [0]]);

  await act(async () => scrollView.props.onMomentumScrollEnd(scrollEvent(0)));
  const [{ x }] = scrollTo.mock.calls.at(-1);
  expect(x).toBe(960);
  // Fabric can report completion for the nonanimated loop correction, too.
  await act(async () => scrollView.props.onMomentumScrollEnd(scrollEvent(x)));
  expect(onAnimateNextPage.mock.calls).toEqual([[0]]);
  expect(ref.current.getCurrentPage()).toBe(0);
  expect(byText('1 / 3')).toHaveLength(1);
});

test.each(['handled', 'always', 'never'])(
  'forwards keyboardShouldPersistTaps=%s to the ScrollView',
  async value => {
    await render(
      <Carousel keyboardShouldPersistTaps={value}>
        <Text>First page</Text>
      </Carousel>
    );
    const [scrollView] = root.container.queryAll(
      node => node.type === ScrollView
    );
    expect(scrollView.props.keyboardShouldPersistTaps).toBe(value);
  }
);

test('leaves keyboardShouldPersistTaps to React Native when omitted', async () => {
  await render(
    <Carousel>
      <Text>First page</Text>
    </Carousel>
  );
  const [scrollView] = root.container.queryAll(
    node => node.type === ScrollView
  );
  expect(scrollView.props.keyboardShouldPersistTaps).toBeUndefined();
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
  await act(async () =>
    getScrollView().props.onMomentumScrollEnd(scrollEvent(0))
  );
  expect(scrollTo).not.toHaveBeenCalled();
  await act(async () =>
    getScrollView().props.onMomentumScrollEnd(scrollEvent(20))
  );
  expect(scrollTo.mock.calls).toEqual([[{ x: 0, y: 0, animated: false }]]);
});

test('repositions the page-zero clone and rearms autoplay when slides are added', async () => {
  const ref = React.createRef();
  const onAnimateNextPage = mock();
  const carousel = count => (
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
    expect(ref.current.getCurrentPage()).toBe(0);
    expect(onAnimateNextPage).not.toHaveBeenCalled();

    await act(async () => nodeMock.timers.tick(40));
    const [[{ x }]] = scrollTo.mock.calls;
    await act(async () => {
      getScrollView().props.onMomentumScrollEnd(scrollEvent(x));
      getScrollView().props.onMomentumScrollEnd(scrollEvent(x));
    });
    expect(onAnimateNextPage).not.toHaveBeenCalled();
    expect(scrollTo).toHaveBeenCalledTimes(1);

    await act(async () => nodeMock.timers.tick(59));
    expect(ref.current.getCurrentPage()).toBe(0);
    await act(async () => nodeMock.timers.tick(1));
    expect(ref.current.getCurrentPage()).toBe(1);
    expect(onAnimateNextPage.mock.calls).toEqual([[1]]);
  } finally {
    nodeMock.timers.reset();
  }
});

test('notifies once and rearms autoplay after a drag back to the same aligned page', async () => {
  const ref = React.createRef();
  const onAnimateNextPage = mock();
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
    await act(async () => getScrollView().props.onScrollBeginDrag());
    await act(async () => nodeMock.timers.tick(100));
    expect(ref.current.getCurrentPage()).toBe(0);
    await act(async () =>
      getScrollView().props.onScrollEndDrag(scrollEvent(x))
    );
    await act(async () =>
      getScrollView().props.onMomentumScrollEnd(scrollEvent(x))
    );
    expect(onAnimateNextPage.mock.calls).toEqual([[0]]);

    await act(async () => nodeMock.timers.tick(60));
    await act(async () =>
      getScrollView().props.onMomentumScrollEnd(scrollEvent(x))
    );
    expect(onAnimateNextPage.mock.calls).toEqual([[0]]);

    await act(async () => nodeMock.timers.tick(39));
    expect(ref.current.getCurrentPage()).toBe(0);
    await act(async () => nodeMock.timers.tick(1));
    expect(ref.current.getCurrentPage()).toBe(1);
    expect(onAnimateNextPage.mock.calls).toEqual([[0], [1]]);
  } finally {
    nodeMock.timers.reset();
  }
});

const timedCarousel = ({
  delay = 100,
  count = 3,
  currentPage = 0,
  isLooped = false,
  swipe,
  onAnimateNextPage,
  onPageBeingChanged,
  ref
} = {}) => (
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
const tick = ms => act(async () => nodeMock.timers.tick(ms));
const releaseDrag = x => {
  const event = scrollEvent(x);
  event.nativeEvent.velocity = { x: 0, y: 0 };
  return act(async () => getScrollView().props.onScrollEndDrag(event));
};
const settle = x =>
  act(async () => getScrollView().props.onMomentumScrollEnd(scrollEvent(x)));

const beginDrag = () =>
  act(async () => getScrollView().props.onScrollBeginDrag());
const beginMomentum = x =>
  act(async () => getScrollView().props.onMomentumScrollBegin(scrollEvent(x)));

test('web scroll without drag or momentum events restarts autoplay from the settled page', async () => {
  const ref = React.createRef();
  const onAnimateNextPage = mock();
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
    const scroll = x =>
      act(async () => getScrollView().props.onScroll(scrollEvent(x)));
    await scroll(320); // Initial placement of slide 2.
    await tick(389);
    await scroll(240);
    await tick(90); // The original autoplay deadline passes mid-scroll.
    await scroll(100);
    await tick(90);
    expect(ref.current.getCurrentPage()).toBe(1);
    expect(onAnimateNextPage.mock.calls).toEqual([]);

    await scroll(0);
    await tick(150);
    expect(ref.current.getCurrentPage()).toBe(0);
    expect(scrollTo.mock.calls.at(-1)).toEqual([
      { x: 960, y: 0, animated: false }
    ]);
    await scroll(960); // Browser feedback from the instant loop correction.
    await tick(399);
    expect(ref.current.getCurrentPage()).toBe(0);
    await tick(1);
    expect(ref.current.getCurrentPage()).toBe(1);
    expect(onAnimateNextPage.mock.calls).toEqual([[0], [1]]);
  } finally {
    nodeMock.timers.reset();
    native.Platform.OS = 'ios';
  }
});

const testWebLoop = (name, check) => {
  test(name, async () => {
    native.Platform.OS = 'web';
    nodeMock.timers.enable({ apis: ['Date', 'setTimeout'] });
    try {
      await check(async (currentPage = 1, carouselProps = {}) => {
        const ref = React.createRef();
        const changed = mock();
        const predicted = mock();
        webNode = {
          scrollLeft: 0,
          scrollWidth: 1280,
          clientWidth: 320,
          scroll: mock(({ left }) => {
            webNode.scrollLeft = left;
          })
        };
        const update = props =>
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
        const props = () => getScrollView().props;
        const scroll = (x = webNode.scrollLeft) =>
          act(async () => {
            webNode.scrollLeft = x;
            props().onScroll(scrollEvent(x));
          });
        const wheel = (event, movedTo) =>
          act(async () => {
            // Chromium can apply the delta before delivering a wheel listener.
            if (movedTo !== undefined) webNode.scrollLeft = movedTo;
            props().onWheel(
              typeof event === 'number' ? { deltaX: event } : event
            );
          });
        const page = () => ref.current.getCurrentPage();
        await scroll();
        predicted.mockClear();
        return { changed, page, predicted, props, ref, scroll, update, wheel };
      });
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
      const { changed, page, predicted, scroll, wheel } = await setup(start);
      await tick(389);
      await wheel(delta, wall);
      await scroll(wall);
      expect(webNode.scroll.mock.calls).toEqual([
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
      const { changed, page, predicted, scroll, wheel } = await setup(start);
      const direction = Math.sign(delta);
      for (let cycle = 0; cycle < 3; cycle += 1) {
        for (const distance of [300, 600, 640]) {
          await wheel(300 * direction);
          await scroll(inner + direction * distance);
          await tick(30);
        }
        expect(webNode.scrollLeft).toBe(inner);
        expect(page()).toBe(start);
      }
      expect(webNode.scroll.mock.calls).toHaveLength(3);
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
    const { changed, page, scroll, wheel } = await setup();
    await wheel(300);
    await scroll(620);
    await tick(30);
    await wheel(400);
    await scroll(959.125); // The DOM widths report an edge of 960.
    expect(webNode.scroll.mock.calls).toEqual([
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
    const { changed, scroll, wheel } = await setup();
    webNode.scrollWidth = 1282;
    await wheel(400);
    await scroll(960);
    expect(webNode.scroll).not.toHaveBeenCalled();
    await wheel(40);
    await scroll(962);
    expect(webNode.scroll.mock.calls).toEqual([
      [{ left: 322, behavior: 'instant' }]
    ]);
    webNode.scrollLeft = 640;
    await tick(150);
    expect(changed.mock.calls).toEqual([[0]]);
  }
);

testWebLoop(
  'touch can pass the wall and reverse without settling until release',
  async setup => {
    const { changed, page, props, scroll } = await setup();
    await act(async () =>
      props().onTouchStart({
        nativeEvent: { touches: [{ clientX: 250, clientY: 40 }] }
      })
    );
    await act(async () =>
      props().onTouchMove({
        nativeEvent: { touches: [{ clientX: 100, clientY: 40 }] }
      })
    );
    await scroll(960);
    expect(webNode.scrollLeft).toBe(320);
    await scroll(540);
    await scroll(510);
    await tick(500);
    expect(page()).toBe(1);
    expect(changed.mock.calls).toEqual([]);
    await act(async () => props().onTouchEnd({ nativeEvent: { touches: [] } }));
    await tick(150);
    expect(changed.mock.calls).toEqual([[0]]);
  }
);

for (const [name, event] of [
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
]) {
  testWebLoop(
    `does not restart quiet time for ${name} wheel input`,
    async setup => {
      const { changed, scroll, wheel } = await setup();
      await wheel(734);
      await scroll(960);
      await tick(100);
      if (event.target) event.target.parentElement = webNode;
      await wheel(event);
      await tick(50);
      expect(changed.mock.calls).toEqual([[0]]);
    }
  );
}

testWebLoop(
  'pure programmatic movement cannot rebase an outer slot',
  async setup => {
    const { changed, ref, scroll } = await setup();
    await act(async () => ref.current.animateToPage(0));
    await scroll(0);
    expect(webNode.scroll).not.toHaveBeenCalled();
    await tick(150);
    expect(changed.mock.calls).toEqual([[0]]);
    expect(webNode.scrollLeft).toBe(640);
  }
);

testWebLoop(
  'waits for movement beyond the Add Page command before claiming a wheel burst',
  async setup => {
    const { changed, page, ref, scroll, update, wheel } = await setup(0, {
      count: 1
    });
    await update({ count: 2 });
    await tick(1);
    await act(async () => ref.current.animateToPage(1));
    await wheel(734);
    await scroll(0); // Echo of the opening instant jump, not wheel motion.
    await scroll(120); // Still inside the smooth command's trajectory.
    expect(webNode.scroll).not.toHaveBeenCalled();
    await wheel(734, 960);
    await scroll(960);
    expect(webNode.scroll.mock.calls).toEqual([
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
    const { changed, ref, scroll, update, wheel } = await setup(0, {
      count: 1
    });
    await update({ count: 2 });
    await tick(1);
    await act(async () => ref.current.animateToPage(1));
    await scroll(320); // Smooth target is reached, but its quiet timer is still pending.
    await tick(40);
    await wheel(734, 960);
    await scroll(960);
    expect(webNode.scrollLeft).toBe(320);
    await tick(150);
    expect(changed.mock.calls).toEqual([[1], [0]]);
  }
);

testWebLoop('a single exact cycle keeps its starting page', async setup => {
  const { changed, scroll, wheel } = await setup();
  await wheel(640, 960);
  await scroll(960);
  expect(webNode.scrollLeft).toBe(320);
  await tick(150);
  expect(changed).not.toHaveBeenCalled();
});

testWebLoop(
  'an ancestor canceling a wheel cannot claim its scroll sample',
  async setup => {
    const { changed, props, scroll } = await setup();
    await act(async () => {
      const event = { deltaX: 734, defaultPrevented: false };
      props().onWheel(event);
      event.defaultPrevented = true;
    });
    await scroll(960);
    expect(webNode.scroll).not.toHaveBeenCalled();
    await tick(150);
    expect(changed).not.toHaveBeenCalled();
  }
);

for (const options of [{ isLooped: false }, { swipe: false }, { count: 3 }]) {
  testWebLoop(
    `does not register the wall behavior for ${JSON.stringify(options)}`,
    async setup => {
      const { props, scroll } = await setup(1, options);
      expect(props().onWheel).toBeUndefined();
      expect(props().onTouchMove).toBeUndefined();
      await scroll(960);
      expect(webNode.scroll).not.toHaveBeenCalled();
    }
  );
}

testWebLoop(
  'real opposite wheel motion claims an in-flight animation',
  async setup => {
    const { changed, page, ref, scroll, wheel } = await setup();
    await act(async () => ref.current.animateToPage(0));
    await scroll(400);
    await wheel(-600);
    await scroll(0);
    expect(webNode.scroll.mock.calls).toEqual([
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
  const ref = React.createRef();
  native.Platform.OS = 'web';
  nodeMock.timers.enable({ apis: ['setTimeout'] });
  try {
    await render(timedCarousel({ delay: 400, currentPage: 1, ref }));
    await layout();
    await tick(390);
    const { props } = getScrollView();
    await act(async () => {
      props.onTouchStart();
      props.onScroll(scrollEvent(100));
    });
    await tick(500);
    expect(ref.current.getCurrentPage()).toBe(1);
    await act(async () =>
      props.onTouchCancel({ nativeEvent: { touches: [] } })
    );
    await act(async () => props.onScroll(scrollEvent(0)));
    await tick(150);
    expect(ref.current.getCurrentPage()).toBe(0);
    await tick(400);
    expect(ref.current.getCurrentPage()).toBe(1);
  } finally {
    nodeMock.timers.reset();
    native.Platform.OS = 'ios';
  }
});

test('web scroll can settle away from an interrupted animated target', async () => {
  const ref = React.createRef();
  const onAnimateNextPage = mock();
  native.Platform.OS = 'web';
  nodeMock.timers.enable({ apis: ['setTimeout'] });
  try {
    await render(timedCarousel({ delay: 400, onAnimateNextPage, ref }));
    await layout();
    await tick(1);
    await tick(399);
    expect(ref.current.getCurrentPage()).toBe(1);
    expect(scrollTo.mock.calls.at(-1)).toEqual([
      { x: 320, y: 0, animated: true }
    ]);
    const { onScroll } = getScrollView().props;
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

const setReduceMotion = enabled =>
  act(async () => reduceMotionChanged(enabled));
const deferReduceMotionRead = () => {
  const { promise, resolve } = Promise.withResolvers();
  AccessibilityInfo.isReduceMotionEnabled.mockReturnValue(promise);
  return resolve;
};

test.each(['ios', 'android'])(
  'honors initial Reduce Motion for autoplay, layout and controls on %s',
  async platform => {
    native.Platform.OS = platform;
    const resolvePreference = deferReduceMotionRead();
    const ref = React.createRef();
    const onAnimateNextPage = mock();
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
      await act(async () => next.props.onPress());
      await act(async () => ref.current.animateToPage(2));
      await act(async () => first.props.onPress());
      expect(scrollTo.mock.calls).toEqual([
        [{ x: 320, y: 0, animated: false }],
        [{ x: 640, y: 0, animated: false }],
        [{ x: 960, y: 0, animated: false }]
      ]);
      await settle(640);
      await settle(960);
      await tick(200);
      expect(ref.current.getCurrentPage()).toBe(0);
      expect(onAnimateNextPage.mock.calls).toEqual([[1], [2], [0]]);
      expect(scrollTo).toHaveBeenCalledTimes(3);

      await beginDrag();
      await releaseDrag(640);
      await settle(640);
      expect(ref.current.getCurrentPage()).toBe(2);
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
  const onAnimateNextPage = mock();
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
  const ref = React.createRef();
  const onAnimateNextPage = mock();
  await render(timedCarousel({ ref, autoplay: false, onAnimateNextPage }));
  await measure();
  await act(async () => ref.current.animateToPage(1));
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
  expect(ref.current.getCurrentPage()).toBe(1);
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
  const ref = React.createRef();
  await render(timedCarousel({ ref }));
  const carousel = ref.current;
  await render(<View />);
  expect(removeReduceMotionSubscription).toHaveBeenCalledTimes(1);
  await act(async () => resolvePreference(false));
  await setReduceMotion(true);
  expect(carousel.reduceMotion).toBeUndefined();
  expect(carousel.timer).toBeUndefined();
});

test('ignores a loop pre-jump echo and a superseded animated destination', async () => {
  const ref = React.createRef();
  const onAnimateNextPage = mock();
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
    await act(async () => ref.current.animateToPage(1));
    expect(scrollTo.mock.calls).toEqual([
      [{ x: 0, y: 0, animated: false }],
      [{ x: 320, y: 0, animated: true }]
    ]);
    await settle(0);
    expect(ref.current.getCurrentPage()).toBe(1);
    expect(scrollTo).toHaveBeenCalledTimes(2);
    expect(onAnimateNextPage.mock.calls).toEqual([[1]]);

    await act(async () => ref.current.animateToPage(2));
    await tick(30);
    await settle(320);
    expect(ref.current.getCurrentPage()).toBe(2);
    expect(scrollTo).toHaveBeenCalledTimes(3);
    await tick(30);
    await settle(640 + 1 / 3);
    await tick(30);
    await settle(320);
    expect(ref.current.getCurrentPage()).toBe(2);
    expect(scrollTo).toHaveBeenCalledTimes(3);
    await tick(69);
    expect(onAnimateNextPage.mock.calls).toEqual([[1], [2]]);
    await tick(1);
    expect(onAnimateNextPage.mock.calls).toEqual([[1], [2], [0]]);
  } finally {
    nodeMock.timers.reset();
  }
});

test('ignores a superseded animation completion after resize placement', async () => {
  const ref = React.createRef();
  const onAnimateNextPage = mock();
  await render(
    <Carousel ref={ref} autoplay={false} onAnimateNextPage={onAnimateNextPage}>
      <Text>First page</Text>
      <Text>Second page</Text>
      <Text>Third page</Text>
    </Carousel>
  );
  await measure(100);
  scrollTo.mockClear();
  await act(async () => ref.current.animateToPage(2));
  await measure(200);
  expect(scrollTo.mock.calls).toEqual([
    [{ x: 200, y: 0, animated: true }],
    [{ x: 400, y: 0, animated: false }]
  ]);
  await settle(400);
  await settle(200);
  expect(ref.current.getCurrentPage()).toBe(2);
  expect(onAnimateNextPage.mock.calls).toEqual([[2]]);
  expect(scrollTo).toHaveBeenCalledTimes(2);
});

test('settles a release at zero without momentum and uses the latest autoplay delay', async () => {
  const onAnimateNextPage = mock();
  const ref = React.createRef();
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
    expect(ref.current.getCurrentPage()).toBe(0);
    await tick(1);
    expect(onAnimateNextPage.mock.calls).toEqual([[0], [1]]);
  } finally {
    nodeMock.timers.reset();
  }
});

test('settles the latest release offset and ignores late momentum from that drag', async () => {
  const ref = React.createRef();
  const onAnimateNextPage = mock();
  nodeMock.timers.enable({ apis: ['setTimeout'] });
  try {
    await render(timedCarousel({ ref, onAnimateNextPage }));
    await layout();
    await tick(0);
    scrollTo.mockClear();
    await beginDrag();
    await releaseDrag(155);
    await act(async () => getScrollView().props.onScroll(scrollEvent(290)));
    await tick(60);
    expect(onAnimateNextPage.mock.calls).toEqual([[1]]);
    expect(scrollTo.mock.calls).toEqual([[{ x: 320, y: 0, animated: false }]]);

    await tick(60);
    await settle(290);
    await settle(320);
    await beginMomentum(290);
    await settle(640);
    expect(ref.current.getCurrentPage()).toBe(1);
    expect(scrollTo).toHaveBeenCalledTimes(1);
    await tick(39);
    expect(onAnimateNextPage.mock.calls).toEqual([[1]]);
    await tick(1);
    expect(onAnimateNextPage.mock.calls).toEqual([[1], [2]]);
    await settle(640);

    await beginDrag();
    await releaseDrag(0);
    await settle(0);
    expect(ref.current.getCurrentPage()).toBe(0);
    await act(async () => ref.current.animateToPage(1));
    await settle(320);
    expect(ref.current.getCurrentPage()).toBe(1);
    expect(onAnimateNextPage.mock.calls).toEqual([[1], [2], [0], [1]]);
  } finally {
    nodeMock.timers.reset();
  }
});

test('waits for native paging after release even with zero velocity and equal offsets', async () => {
  const onAnimateNextPage = mock();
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
      getScrollView().props.onScroll(event);
      getScrollView().props.onScrollEndDrag(event);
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
  const onAnimateNextPage = mock();
  const ref = React.createRef();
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
    await act(async () => ref.current.animateToPage(2));
    await tick(60);
    await settle(270);
    expect(onAnimateNextPage.mock.calls).toEqual([[2]]);
    expect(scrollTo.mock.calls).toEqual([[{ x: 640, y: 0, animated: true }]]);
  } finally {
    nodeMock.timers.reset();
  }
});

test('ignores a nonfinite release offset and cancels pending release on unmount', async () => {
  const onAnimateNextPage = mock();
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
    const onAnimateNextPage = mock();
    nodeMock.timers.enable({ apis: ['setTimeout'] });
    try {
      await render(timedCarousel({ onAnimateNextPage }));
      await layout();
      await tick(0);
      scrollTo.mockClear();
      const { onMomentumScrollEnd, onScrollBeginDrag } = getScrollView().props;
      await act(async () => {
        onMomentumScrollEnd(scrollEvent(offset));
        onScrollBeginDrag();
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
  const onAnimateNextPage = mock();
  nodeMock.timers.enable({ apis: ['setTimeout'] });
  try {
    await render(timedCarousel({ onAnimateNextPage }));
    await layout();
    await tick(0);
    await act(async () => getScrollView().props.onScrollBeginDrag());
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
  const ref = React.createRef();
  const onAnimateNextPage = mock();
  native.Platform.OS = 'android';
  nodeMock.timers.enable({ apis: ['setTimeout'] });
  try {
    await render(timedCarousel({ ref, onAnimateNextPage }));
    await layout();
    await tick(0);
    scrollTo.mockClear();
    await act(async () => ref.current.animateToPage(1));
    expect(scrollTo.mock.calls).toEqual([[{ x: 320, y: 0, animated: true }]]);
    expect(onAnimateNextPage.mock.calls).toEqual([[1]]);
    scrollTo.mockClear();
    onAnimateNextPage.mockClear();

    await act(async () => getScrollView().props.onScrollBeginDrag());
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
    expect(ref.current.getCurrentPage()).toBe(1);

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
  const ref = React.createRef();
  const onAnimateNextPage = mock();
  nodeMock.timers.enable({ apis: ['setTimeout'] });
  try {
    await render(timedCarousel({ ref, onAnimateNextPage }));
    await layout();
    await tick(0);
    scrollTo.mockClear();
    await act(async () => ref.current.animateToPage(1));
    expect(scrollTo.mock.calls).toEqual([[{ x: 320, y: 0, animated: true }]]);
    expect(onAnimateNextPage.mock.calls).toEqual([[1]]);

    await tick(60);
    await settle(320);
    await tick(40);
    expect(ref.current.getCurrentPage()).toBe(1);
    await tick(20);
    await settle(320);
    expect(onAnimateNextPage.mock.calls).toEqual([[1]]);
    expect(scrollTo).toHaveBeenCalledTimes(1);
    await tick(39);
    expect(ref.current.getCurrentPage()).toBe(1);
    await tick(1);
    expect(onAnimateNextPage.mock.calls).toEqual([[1], [2]]);
  } finally {
    nodeMock.timers.reset();
  }
});

test('appending a slide does not interrupt an animation to an unchanged slot', async () => {
  const ref = React.createRef();
  const onAnimateNextPage = mock();
  nodeMock.timers.enable({ apis: ['setTimeout'] });
  try {
    await render(timedCarousel({ ref, onAnimateNextPage }));
    await layout();
    await tick(0);
    scrollTo.mockClear();
    await act(async () => ref.current.animateToPage(1));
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
    expect(getScrollView().children[0].props.style).toEqual({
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
    const onAnimateNextPage = mock();
    const carousel = loop => (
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
  const ref = React.createRef();
  const onAnimateNextPage = mock();
  const carousel = isLooped => (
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
    await act(async () => ref.current.animateToPage(1));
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
  const onAnimateNextPage = mock();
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
  const ref = React.createRef();
  const onAnimateNextPage = mock();
  const onPageBeingChanged = mock();
  const carousel = children => (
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
    getScrollView().props.onScroll(scrollEvent(320));
    getScrollView().props.onMomentumScrollEnd(scrollEvent(0));
    ref.current.animateToPage(0);
  });
  expect(scrollTo).not.toHaveBeenCalled();
  expect(ref.current.getCurrentPage()).toBe(2);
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
  expect(ref.current.getCurrentPage()).toBe(2);
  expect(onAnimateNextPage).not.toHaveBeenCalled();
});

test.each([
  ['zero width', 0, [0, 320]],
  ['nonfinite width', Infinity, [0, 320]],
  ['nonfinite offsets', 320, [NaN, Infinity, -Infinity]]
])(
  'ignores scroll and momentum events with %s',
  async (_label, width, offsets) => {
    const ref = React.createRef();
    const onAnimateNextPage = mock();
    const onPageBeingChanged = mock();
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
        getScrollView().props.onScroll(scrollEvent(x));
        getScrollView().props.onMomentumScrollEnd(scrollEvent(x));
      });
      expect(ref.current.getCurrentPage()).toBe(1);
    }
    expect(onPageBeingChanged).not.toHaveBeenCalled();
    expect(onAnimateNextPage).not.toHaveBeenCalled();
    expect(scrollTo).not.toHaveBeenCalled();
  }
);

test('keeps a valid imperative selection before layout and only scrolls once measured', async () => {
  const ref = React.createRef();
  const onAnimateNextPage = mock();
  await render(
    <Carousel ref={ref} autoplay={false} onAnimateNextPage={onAnimateNextPage}>
      <Text>First page</Text>
      <Text>Second page</Text>
    </Carousel>
  );
  await act(async () => ref.current.animateToPage(1));
  expect(ref.current.getCurrentPage()).toBe(1);
  expect(onAnimateNextPage.mock.calls).toEqual([[1]]);
  expect(scrollTo).not.toHaveBeenCalled();

  await measure();
  expect(scrollTo.mock.calls).toEqual([[{ x: 320, y: 0, animated: false }]]);
});

test('pressing the active bullet does not scroll, notify, or reset the autoplay deadline', async () => {
  const onAnimateNextPage = mock();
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
    await act(async () => activeBullet.props.onPress());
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
  const ref = React.createRef();
  const onAnimateNextPage = mock();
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
  const carousel = children => (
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
    expect(ref.current.getCurrentPage()).toBe(0);
  });
  await render(carousel(first));
  await tickLayout();
  expect(scrollTo.mock.calls).toEqual([[{ x: 0, y: 0, animated: false }]]);
  const [[{ x }]] = scrollTo.mock.calls;
  await act(async () =>
    getScrollView().props.onMomentumScrollEnd(scrollEvent(x))
  );
  expect(scrollTo).toHaveBeenCalledTimes(1);
  expect(onAnimateNextPage.mock.calls).toEqual([[0]]);
  expect(ref.current.getCurrentPage()).toBe(0);
  expect(byText('1 / 1')).toHaveLength(1);
  expect(byText('First page')).toHaveLength(1);
  expect(byText('Second page')).toHaveLength(0);
  expect(byText('Third page')).toHaveLength(0);
});

test('keyed stateful slides keep their original instances when reordered in a loop', async () => {
  const ref = React.createRef();
  let nextInstance = 0;
  function Slide({ id }) {
    const [instance] = React.useState(() => {
      nextInstance += 1;
      return nextInstance;
    });
    return <Text>{`${id}:${instance}`}</Text>;
  }
  const carousel = ids => (
    <Carousel autoplay={false} currentPage={1} ref={ref}>
      {ids.map(id => (
        <Slide id={id} key={id} />
      ))}
    </Carousel>
  );
  const slideContents = () =>
    getScrollView().children.map(
      slot => slot.children[0].children[0].children[0]
    );

  await render(carousel(['a', 'copy:a', 'c']));
  const [a, b, c, aCopy, bCopy] = slideContents();
  expect(aCopy).not.toBe(a);
  expect(bCopy).not.toBe(b);

  await render(carousel(['copy:a', 'c', 'a']));
  const [newB, newC, newA, newBCopy, cCopy] = slideContents();
  expect([newB, newC, newA, newBCopy]).toEqual([b, c, a, bCopy]);
  expect(cCopy).not.toBe(c);
  expect(ref.current.getCurrentPage()).toBe(1);
});

const flattenStyle = style => Object.assign({}, ...[style].flat(Infinity));
const bulletTargets = () =>
  root.container.queryAll(
    node => node.type === native.TouchableWithoutFeedback
  );
const arrowTargets = () =>
  root.container.queryAll(node => node.type === native.TouchableOpacity);
const controlProps = ({ props }) => ({
  accessibilityRole: props.accessibilityRole,
  accessibilityLabel: props.accessibilityLabel,
  accessibilityState: props.accessibilityState,
  disabled: props.disabled
});

function expectMinimumTouchTarget(style) {
  const { minWidth, minHeight } = flattenStyle(style);
  expect(minWidth).toBeGreaterThanOrEqual(48);
  expect(minHeight).toBeGreaterThanOrEqual(48);
}

test('bullets expose one named button per logical slide and update selected state', async () => {
  const carousel = props => (
    <Carousel autoplay={false} bullets {...props}>
      <Text>First page</Text>
      <Text>Second page</Text>
    </Carousel>
  );
  const chosenBulletStyle = { backgroundColor: 'blue' };
  const getBulletAccessibilityLabel = (index, count) =>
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
    expect(bullet.props.hitSlop).toBeUndefined();
    const [target] = bullet.children;
    expectMinimumTouchTarget(target.props.style);
    expect(flattenStyle(target.children[0].props.style)).toMatchObject({
      width: 10,
      height: 10
    });
  }

  await render(carousel({ getBulletAccessibilityLabel, chosenBulletStyle }));
  await act(async () => bulletTargets()[1].props.onPress());
  const [unselected, selected] = bulletTargets();
  expect(unselected.props.accessibilityState.selected).toBe(false);
  expect(selected.props.accessibilityState.selected).toBe(true);
  expect(selected.props.accessibilityLabel).toBe('Diapositiva 2 de 2');
  expect(
    flattenStyle(selected.children[0].children[0].props.style)
  ).toMatchObject(chosenBulletStyle);
});

test('arrows have default button labels, touch targets, and disabled non-loop edges', async () => {
  const onAnimateNextPage = mock();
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
    expect(arrow.props.hitSlop).toBeUndefined();
    expectMinimumTouchTarget(arrow.props.style);
    expect(flattenStyle(arrow.props.style)).toMatchObject(arrowStyle);
  }
  expect(byText('Left')).toHaveLength(1);
  expect(byText('Right')).toHaveLength(1);
  await act(async () => right.props.onPress());
  expect(arrowTargets().map(arrow => arrow.props.disabled)).toEqual([
    false,
    true
  ]);
  expect(onAnimateNextPage.mock.calls).toEqual([[1]]);
});

test('arrows can have localized labels and disable only when too few slides can loop', async () => {
  const carousel = count => (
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
