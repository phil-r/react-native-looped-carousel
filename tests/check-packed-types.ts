import {
  cpSync,
  existsSync,
  mkdtempSync,
  rmSync,
  writeFileSync
} from 'node:fs';
import { join } from 'node:path';
import { $ } from 'bun';

const root = join(import.meta.dir, '..');
// Keep the throwaway consumer out of the packlist and reuse the root's pinned
// React and React Native types via the usual node_modules lookup.
const scratch = mkdtempSync(join(root, 'node_modules/.pack-test-'));
const consumer = join(scratch, 'consumer');
const cache = join(scratch, 'npm-cache');
const packageName = 'react-native-looped-carousel';

try {
  const [{ filename }] =
    (await $`npm pack --cache ${cache} --json --pack-destination ${scratch}`
      .cwd(root)
      .json()) as [{ filename: string }];

  cpSync(join(root, 'tsconfig.json'), join(scratch, 'tsconfig.json'));
  cpSync(
    join(import.meta.dir, 'consumer.types.tsx'),
    join(consumer, 'consumer.types.tsx')
  );
  cpSync(
    join(import.meta.dir, 'tsconfig.consumer.json'),
    join(consumer, 'tsconfig.json')
  );
  writeFileSync(
    join(consumer, 'package.json'),
    '{"private":true,"type":"module"}\n'
  );

  const tarball = join(scratch, filename);
  await $`npm install --cache ${cache} --offline --ignore-scripts --legacy-peer-deps --no-audit --no-fund --no-package-lock ${tarball}`.cwd(
    consumer
  );

  for (const artifact of ['index.js', 'Carousel.js', 'index.d.ts']) {
    if (
      !existsSync(join(consumer, 'node_modules', packageName, 'dist', artifact))
    ) {
      throw new Error(`Packed ${packageName} is missing dist/${artifact}`);
    }
  }
  const tsc = join(root, 'node_modules/typescript/bin/tsc');
  await $`node ${tsc} -p tsconfig.json`.cwd(consumer);
} finally {
  rmSync(scratch, { recursive: true, force: true });
}
