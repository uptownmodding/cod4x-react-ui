import {readdir} from 'node:fs/promises';
import {join, resolve} from 'node:path';

export const watchTreeEntry = 'cod4-react:watch-tree';
const ignored = new Set(['.git', '.react-hud-cache', 'node_modules', 'generated', 'build', 'dist', 'uptown-react-hud']);

export function watchTreePlugin(directory, excludedPaths) {
  const paths = new Set(excludedPaths.filter(Boolean).map(path => resolve(path)));
  return {
    name: 'cod4-watch-project',
    setup(builder) {
      builder.onResolve({filter: /^cod4-react:watch-tree$/}, () => ({path: watchTreeEntry, namespace: 'cod4-watch'}));
      builder.onLoad({filter: /.*/, namespace: 'cod4-watch'}, async () => {
        const watchFiles = [];
        const watchDirs = [];
        async function collect(current) {
          watchDirs.push(current);
          const entries = await readdir(current, {withFileTypes: true}).catch(error => {
            if (error.code === 'ENOENT') return [];
            throw error;
          });
          for (const entry of entries) {
            const path = join(current, entry.name);
            if (entry.isDirectory() && !ignored.has(entry.name.toLowerCase()) && !paths.has(path)) {
              await collect(path);
            } else if (entry.isFile()) {
              watchFiles.push(path);
            }
          }
        }
        await collect(directory);
        return {contents: 'export {};', watchFiles, watchDirs};
      });
    },
  };
}
