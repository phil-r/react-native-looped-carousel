// Expo Snack SDK 58: react-native-looped-carousel@0.2.0-beta.3,
// react-native-safe-area-context@~5.11.1
import { useEffect, useRef, useState } from 'react';
import { Button, StyleSheet, Text, View } from 'react-native';
import Carousel from 'react-native-looped-carousel';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';

export default function App() {
  const carousel = useRef(null);
  const [pageCount, setPageCount] = useState(1);

  function addPage() {
    setPageCount(count => count + 1);
  }

  function removePage() {
    setPageCount(count => Math.max(1, count - 1));
  }

  useEffect(() => {
    // currentPage is only an initial value. After the child count commits,
    // queue navigation behind the carousel's own deferred layout placement.
    let navigationTimer;
    const commitTimer = setTimeout(() => {
      navigationTimer = setTimeout(() => {
        const pager = carousel.current;
        if (pager && pager.getCurrentPage() !== pageCount - 1) {
          pager.animateToPage(pageCount - 1);
        }
      }, 0);
    }, 0);
    return () => {
      clearTimeout(commitTimer);
      clearTimeout(navigationTimer);
    };
  }, [pageCount]);

  return (
    <SafeAreaProvider>
      <SafeAreaView style={styles.screen}>
        <Carousel ref={carousel} style={styles.fill} autoplay={false} pageInfo>
          {Array.from({ length: pageCount }, (_, index) => (
            <View
              key={index}
              style={[
                styles.slide,
                { backgroundColor: index === 0 ? '#BADA55' : 'lightblue' }
              ]}
            >
              <Text style={styles.pageTitle}>Page {index + 1}</Text>
              <Button title="Add Page" onPress={addPage} />
              <Button
                title="Remove Page"
                onPress={removePage}
                disabled={pageCount === 1}
              />
            </View>
          ))}
        </Carousel>
      </SafeAreaView>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#fff' },
  fill: { flex: 1 },
  slide: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12 },
  pageTitle: { color: '#222', fontSize: 24, fontWeight: '600' }
});
